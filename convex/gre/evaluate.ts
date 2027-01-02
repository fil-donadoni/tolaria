// Position heuristic for the vs-AI Bot (ADR 0000, issue #111, ADR 0018).
//
// `evaluate(state, playerId)` scores a GameState from `playerId`'s point of
// view: higher is better for that player. It is the leaf estimate the greedy
// 1-ply selection (issue #111) and the truncated ISMCTS rollouts (issue #112)
// use to compare candidate continuations. Tests assert the ORDERING, not the
// magnitudes (the weights are expected to be re-tuned). The contract:
//
//   * a won position outranks any non-won position, a lost one ranks below all;
//   * more life, more board, more cards in hand and in play, and more available
//     mana each raise the score, all else equal;
//   * a richer creature (more power/toughness, higher mana value, evasion and
//     combat-relevant keywords) is worth more than a vanilla of the same size;
//   * a defender (can't attack) is worth less than an equivalent attacker.
//
// Forge-scale magnitudes (ADR 0018). The whole eval is on Forge's ~100-base
// scale: a creature is worth in the hundreds, life and material commensurate.
// This is the numeric headroom that later slices use to make a wasted card a
// decisive loss and to distinguish a bomb from a vanilla. `WIN_SCORE` still
// dominates every reachable material margin.
//
// PURE: no Math.random, no mutation, no ctx. Reads effective P/T through the
// layer system so static buffs (counters, anthems) are reflected.

import { hasCastPermissionFlash } from "./castPermissions";
import type { CardInstanceState, GameState, PlayerState } from "./state";
import {
    hasInfect,
    isCombatDamageImmune,
    isDamageUnpreventableThisTurn,
    sourcePreventionShieldApplies,
    revertAnimation,
    shouldEnterTapped,
} from "./state";
import {
    validateAttackerEligibility,
    validateBlockerEligibility,
} from "./combat";
import {
    anyCombatDamageUnpreventableStatic,
    isCombatDamageUnpreventable,
} from "./combatDamagePrevention";
import { classLevelActivationViolation } from "../cards/abilities/classLevels";
import { activationPreconditionViolation } from "./activationPrecondition";
import { lethalDamageThreshold } from "./lethalDamage";
import { beginLayer7Pass, getEffectivePT, type Layer7Pass } from "./layers";
import {
    isCreature,
    isLand,
    hasNonManaActivatedAbility,
    isTapLockedBySummoningSickness,
    hasInstantSpeed,
    manaValue,
    finiteManaUsesRemaining,
    hasManaAbility,
    isPlaneswalker,
    isExpiringAnimatedBody,
    POISON_LOSS_COUNTERS,
    LAND_DROPS_PER_TURN,
    liveStaticDefinition,
    PLACEHOLDER_CARD_ID,
} from "./constants";
import {
    currentLoyalty,
    LOYALTY_COUNTER_KEY,
    loyaltyActivationsExhausted,
    loyaltyTimingOpen,
} from "./loyalty";
import { turnFaceUpCosts } from "./morph";
import type { ActivatedAbility, GameEvent } from "../cards/types";
import {
    getEffectiveActivatedAbilities,
    isAnimatedCreature,
} from "./activatedAbilities";
// Issue #1890 item 3 — the single authority on whether an activation could just
// as well happen in a later, better-informed window (CR 117.1b / 602.5d).
import {
    expiringBodyHasCombatUse,
    isDeferrableStackAbility,
    selfAnimateOp,
} from "./ai/abilityTiming";
import { loyaltyRealizationRatio } from "./ai/loyaltyValue";
import { scheduledEndStepDeparture } from "./ai/doomedEntry";
import { holdsUnpayableLossObligation } from "./ai/paymentObligation";
import {
    asEventualCreature,
    isCounterClockCreature,
} from "./ai/counterClockCreature";
import { isConditionalCreature } from "./ai/conditionalCreature";
import {
    PHASE_IN_RETURN,
    pendingBattlefieldReturns,
    returnMissesBlocks,
    stateWithPendingReturns,
    type PendingReturn,
} from "./ai/pendingReturn";
import { pendingDrawCount } from "./ai/pendingDraw";
import { exileWaitingReturns } from "./ai/exileWaitingPayoff";
import {
    graveyardRecursionReach,
    isSelfReachableInGraveyard,
    latentGraveyardValue,
    reachesGraveyardCard,
    returnsToHandAtOwnUpkeep,
} from "./ai/graveyardReach";
import {
    FACE_DOWN_CARD_ID,
    getInstanceManaCost,
    getInstanceAiValue,
    tryGetDefinition,
} from "../cards";
import { declaresCombatRestrictionStaticEffect } from "../cards/registry";
import { dangerClock, predictCombatOutcome } from "./dangerClock";
import { castableHeldInteraction } from "./heldInteraction";
import { isEncodedForController } from "./cipher";
import {
    exileCastLatent,
    exileCastRoutes,
    graveyardCastMechanismForMember,
} from "./castCost";
import { getPrintedEscape } from "./escape";
import { getForetellCost } from "./foretell";
import {
    canPayCost,
    castCostTotal,
    castProbeFor,
    coversCostColors,
    type ManaUnits,
} from "./manaAvailability";
import {
    deploymentShare,
    deploymentWaits,
    type DeploymentBase,
} from "./ai/deploymentDelay";
import {
    censusOf,
    newManaCensusMemo,
    type ManaCensus,
    type ManaCensusMemo,
} from "./manaCensusMemo";
// Issue #3532 — the colour-coverage quantity, computed for BOTH seats off one
// derivation each: the hand for the seat whose hand may be read, the observed
// evidence (`ai/observedColors.ts`) for the seat whose hand never may be.
import {
    observedColorCoverage,
    ownHandColorCoverage,
} from "./ai/colorCoverage";
import {
    cardValueById,
    declaresStandingLock,
    dslEtbAbilityInFlightValueById,
    dslEtbAbilityValueById,
    dslLatentPiecesById,
    dslRealizedAbilityValueById,
    entryCounterPtDelta,
    latentValue,
    loyaltyArmValueById,
    standingAbilityValueById,
} from "./cardValue";
import { findTriggeredAbility } from "./copy";
import {
    creatureBlockShareRaw,
    creatureValueRaw,
    keywordBonusFor,
} from "./creatureBody";
// Issue #5154 — attack/block/untap restrictions priced on the RESTRICTED side
// and credited to their source, off the engine's own legality collections.
import {
    creatureRestrictionDiscount,
    manaSourceLockDiscount,
    restrictionSourceWorth,
    standingLockMargin,
} from "./ai/restrictionPricing";
import {
    declaresDamageShield,
    replacementStandingWorth,
} from "./ai/replacementPricing";
// Issue #5363 — a standing spell cost modifier priced as mana economy.
import {
    costModifierStandingWorth,
    costModifierTaxOnHolder,
    declaresSpellCostModifier,
} from "./ai/costModifierPricing";
// Issue #2937 — the single authority on which granted keywords are PROTECTIVE
// and on whether anything the opponent is doing can currently reach the
// permanent that carries them.
import { isQuietFor, temporaryDefensiveKeywords } from "./ai/defensiveGrants";
import { inertKeywordDiscount } from "./ai/keywordRelevance";
import {
    carriesEachStepEngine,
    readsSelfConsumingOptionOnBoard,
} from "./ai/cardScriptValue";
import {
    DEFAULT_EVAL_WEIGHTS,
    type EvalWeights,
    type LatentWeights,
} from "./ai/evalWeights";
import {
    standingManaSourceWeight,
    type ManaSourceWeights,
} from "./ai/manaSourceWorth";
import { libraryTerm } from "./ai/decking";
import {
    generatedCorrection,
    type GeneratedCorrection,
} from "./ai/generatedVector/correction";
import { boardConditionalManaShortfall } from "./ai/generatedVector/deckNeeds";
import { isLandDropOpen } from "./ai/asEntersDiscard";
import { exileGrantLapsesAtCleanup } from "./phases";
import { activatedDamageReach } from "./ai/activatedDamageReach";
import { retrievableLinkedExile } from "./ai/linkedExileReach";
import { drawFromEmptyLibraryWins, lossApplies } from "./replacements";
import { sourceQuality } from "./ai/sourceQuality";
import type { LatentLens } from "./ai/grounding";
import { contextFreeLatentLens } from "./ai/grounding";
import {
    asReturnedToHand,
    makeLatentBoardLens,
    type SweepZoneChange,
} from "./ai/latentBoard";
import {
    heldEntryConditionReader,
    heldPredicateReader,
} from "./ai/heldPredicate";
import { firesOnOwnEntryAmongOthers, isEtbAbility } from "./ai/triggerHead";

/** A won position. Large enough to dominate every reachable material margin so
 *  the bot always prefers lethal, and finite so two winning lines stay
 *  comparable by their material margin. Forge-scale material tops out in the
 *  low tens of thousands even on a wide board, far below this.
 *
 *  Kept as a top-level export — byte-identical to `DEFAULT_EVAL_WEIGHTS.winScore`
 *  (issue #2683) — for the many call sites that want the production constant
 *  without threading a weights vector (search.ts's terminal-detection
 *  branches, tests). `evaluate()` itself reads `weights.winScore`, not this. */
export const WIN_SCORE = DEFAULT_EVAL_WEIGHTS.winScore;

// --- Forge-scale material weights (ADR 0018, issue #2683) ------------------
// Tuned for ordering (see file header). On the ~100-base scale a 2/2 vanilla is
// worth ~170, so life, hand and mana are scaled to stay commensurate. Extracted
// into `EvalWeights` (issue #2683) so calibration, a fitted eval, and ladder
// strength experiments can swap a vector instead of editing these constants —
// `weights.lifeWeight` / `weights.permanentWeight` / `weights.manaWeight` below
// are `DEFAULT_EVAL_WEIGHTS`'s `8` / `5` / `12`, this file's old `W_LIFE` /
// `W_PERMANENT` / `W_MANA`. `W_MANA` (`weights.manaWeight`) is weighted so
// DEVELOPING a land stays strictly positive (issue #149): a land drop is
// −cardValue(land) (leaves hand) +permanentWeight (enters battlefield, not a
// creature so no creature value) +manaWeight (adds an untapped source). A
// basic land's latent `cardValue` is NONCREATURE_BASE (8, MV 0), so the delta
// is −8 +5 +12 = +9 > 0 at the default vector — the greedy 1-ply selection and
// the ISMCTS tie-break both prefer the drop over passing.

// --- Reactive flexibility (ADR 0021 slice 1, issue #221; board half issue
// --- #1890 item 3) ---------------------------------------------------------
// Option value of holding an instant-speed answer you can actually use right
// now. For each holdable instant / flash card in hand that the player has
// enough open, untapped mana to cast THIS turn — and, since issue #1890 item 3,
// for each PERMANENT offering a live, affordable instant-speed ACTIVATED option
// — `evaluate` adds a small, bounded bonus. This gives the search a reason to
// KEEP the option rather than spend it for no payoff: a hand that can respond is
// worth more than the same hand tapped out, and so is a board with an untapped
// Mother of Runes over the same board with her tapped.
//
// The board half was blocked on issue #1920 and shipped with it. The credit is
// symmetric — it pays for holding the option in EVERY window, including the
// reactive one where the option should be spent — so while the search applied an
// activation's costs without ever putting its effect on the stack, this term
// priced an option whose payoff no depth of search could see, and turned the
// exact tie between "activate in response to removal" and `pass` into a
// deterministic decline. No scoping of the term repairs that: the leaf reached
// after `pass` legitimately has the option unspent.
//
// Scoped strictly to "can I respond, and with what, right now". It is NOT a
// second count of the card's body: ADR 0018's latent `cardValue` already counts
// the card while it sits in hand (see the `hand` term). This term is ADDITIVE
// and GATED on castability, so the two never double-count — a card you cannot
// afford to cast this turn (mana tapped out) contributes zero flexibility.
//
// Mana model: the affordability check counts untapped mana sources + floating
// mana against the card's mana value, the same color-blind coarse proxy the
// `mana` term uses (CR 601 colored requirements are not modelled here). Bounded
// by `FLEX_CARD_CAP` so a hand stuffed with cheap instants cannot let the term
// dominate genuine material — it only ever tips otherwise-close lines.
// `weights.flexWeight` / `weights.flexCardCap` below (issue #2683) — bonus per
// castable held instant (small: < a land drop's +9), capped at this many
// instants (bound the term).

// --- Latent `cardValue` primitive (ADR 0018, issue #195) -------------------
// The worth of a specific card while it is NOT in play (hand / library /
// graveyard), used for the Hand term and (slice 4) the resolution-choice path.
// Creatures reuse the Forge `evaluateCreature` body, discounted because a card
// in hand still has to be cast (and survive) to realize its board value; non-
// creatures get `base + MV × k`. An `aiValue` override on the CardDefinition
// replaces the derived value verbatim. A card is scored as latent OR realized,
// never both (battlefield permanents keep their realized eval), so the
// issue-#138 material tie-break stays intact.
//
// The pure body of this primitive (`creatureValueRaw`, `latentValue`,
// `cardValueById`) now lives in `./cardValue` (issue #1113, PRD #1107): it has
// no `GameState` dependency, so it is the module the Limited Bot Drafter's
// Pick Heuristic shares with this Brain evaluator instead of re-deriving card
// quality from scratch. Re-exported here (`cardValueById`) and used below
// (`creatureValueRaw`, `latentValue`) so this file's own behavior and tests
// are unchanged.
export { cardValueById } from "./cardValue";

/** Realized Forge-scale value of a creature in play. Reads PERMANENT effective
 *  P/T (ADR 0020 §2) — until-end-of-turn buffs (combat tricks) are excluded so
 *  the leaf does not score a temporary +X/+X as lasting board material, which
 *  gave the bot a false incentive to dump a trick at sorcery speed. Persistent
 *  layers (counters, static buffs) still count. Mana value comes from the
 *  registry / embedded cost. Floored at 0 power/toughness so a shrunk creature
 *  never goes negative through the body term.
 *
 *  Realized worth = body PLUS the creature's DSL ability-script value
 *  (`dslRealizedAbilityValueById`, review #1440): a utility creature in play
 *  (a pinger, a sac outlet) is worth more than a vanilla of the same size, so
 *  the bot values keeping/deploying it correctly. This ALSO restores the
 *  issue-#149 invariant — the latent (in-hand) worth is the discounted body
 *  (`latentCreatureDiscount`× or `latentFlashCreatureDiscount`×, fitted in
 *  (0, 1)) plus the DISCOUNTED ability value (0.5×), both factors < 1, so
 *  latent is strictly below this realized worth for every creature; developing
 *  a good utility creature is always a strictly positive move (it was inverted
 *  before: latent counted the ability, realized did not). The ability value is
 *  derived from the REGISTRY definition keyed by the card's id — the same
 *  projection-safe path the latent term uses, never the wire-stripped
 *  `card.card` blob — so it is identical client- and server-side. Scored on a
 *  creature in play; a creature is scored as realized OR latent, never both,
 *  so the ability value is never double-counted. The one exception to the
 *  #149 ordering is an ETB Ability (issue #4758): spent on entering, it is
 *  latent-only, so a creature whose ETB is most of its worth reads as a loss
 *  when cast into nothing and a gain only through what the ETB did. */
export function evaluateCreature(
    state: GameState,
    card: CardInstanceState,
    /** Issue #3406 — the latent unit prices this valuation runs at. Defaulted
     *  to the production vector, so every caller that has no vector of its own
     *  is unchanged; `evaluate` and the combat deltas pass `weights.latent`,
     *  which is what makes the whole leaf a function of the vector it was
     *  called with (`cardValue.ts`, `dslLatentPieces`). */
    latent: LatentWeights = DEFAULT_EVAL_WEIGHTS.latent,
    /** Issue #4462 — the layer-7 pass of the evaluation this valuation is
     *  part of, so one leaf walks the board's P/T sources once rather than
     *  once per creature. Omitted, the creature is its own pass. */
    pass: Layer7Pass = beginLayer7Pass(state),
    /** Issue #5154 — the two restriction-share units this valuation prices a
     *  "can't attack" / "can't block" / "doesn't untap" at. Defaulted to the
     *  production vector like `latent`; `evaluate` and the combat deltas pass
     *  their `weights`. Issue #5576 — the whole vector, because an animated
     *  each-step engine reads the board its non-creature face reads
     *  (`standingEngineLens`), which is built under it. */
    weights: EvalWeights = DEFAULT_EVAL_WEIGHTS
): number {
    // Until-boundary P/T excluded: a combat trick's buff is not lasting
    // material (ADR 0020 §2).
    const pt = getEffectivePT(state, card, { includeTemporary: false, pass });
    const lastingPower = Math.max(0, pt.power);
    const quietGrants = quietDefensiveGrants(state, card);
    return (
        // Issue #11450 — the board body only: P/T and keywords, never the
        // mana value the creature was cast for (a vanilla 2/2 token and
        // Grizzly Bears are the same on the board).
        creatureValueRaw(
            Math.max(0, pt.power),
            Math.max(0, pt.toughness),
            card.staticAbilities,
            card.counters ?? {}
        ) -
        // Issue #5154 — CR 508.1c / 509.1b / 502.3: what a restriction the
        // layer system cannot show (the creature keeps its P/T and keywords)
        // takes off this body — its attack share when it cannot attack, its
        // block share when it cannot block, both while it sits tapped under a
        // hard untap lock. Zero on every board with no restriction source.
        creatureRestrictionDiscount(state, card, weights, pass) -
        // Issue #2937 — `creatureValueRaw` prices EVERY occurrence in
        // `staticAbilities` off the flat `KEYWORD_BONUS` table, which is right
        // for a printed characteristic and wrong for a duration-scoped
        // defensive GRANT in a position where nothing can reach the creature:
        // a flat, unconditional +30 is what made the bot discard a card to gain
        // indestructible with nothing to be indestructible against. Zero unless
        // the creature both carries such a grant AND stands in a provably quiet
        // position (`ai/defensiveGrants.ts`, fail-closed in every clause), so
        // no other board's valuation moves.
        flatBonusOf(quietGrants, lastingPower) -
        // Issue #5356 — the same table's bonus for a keyword that does
        // NOTHING against the players this creature faces:
        // landwalk with no such land across the table (CR 702.14c);
        // protection from a colour they have not shown (CR 702.16a).
        // Fail-open: zero unless
        // the board proves the keyword inert (`ai/keywordRelevance.ts`).
        inertKeywordDiscount(state, card, lastingPower, quietGrants) +
        // `card` doubles as the ability-gate subject (issue #1936): the
        // trigger system already treats a raw `CardInstanceState` as the
        // `PermanentView` a CR 603.4 condition reads, so a gated trigger's
        // script value is DECIDED for this permanent (was it evoked? dashed?)
        // rather than charged/credited unconditionally. Issue #5576 — an
        // animated non-creature engine (a Howling Mine under March of the
        // Machines) reads the board from its controller's seat, as its
        // non-creature face does (`nonCreatureBodyValue`).
        withEngineRead(card, (open) =>
            dslRealizedAbilityValueById(
                String(card.card.id ?? ""),
                card,
                latent,
                open
                    ? () => standingEngineLens(state, card, weights, pass)
                    : undefined
            )
        )
    );
}

/** Latent Forge-scale worth of a card NOT in play (hand / library / graveyard),
 *  from its live instance — the Hand-term entry point (reads effective P/T, so a
 *  buffed hand card is rare but correct). Pure. */
export function cardValue(
    state: GameState,
    card: CardInstanceState,
    /** Issue #3398 — the board this card is being valued AGAINST, when there
     *  is one. Omitted (every caller outside the hand term) keeps the pure
     *  context-free valuation: a targeted board-affecting Op then prices at
     *  exactly one representative victim, which is the pre-#3398 number. */
    board?: LatentLens,
    /** Issue #3406 — see `evaluateCreature`. */
    latent: LatentWeights = DEFAULT_EVAL_WEIGHTS.latent,
    /** Issue #4462 — see `evaluateCreature`. */
    pass: Layer7Pass = beginLayer7Pass(state),
    /** Issue #4882 — the vector's `latentCreatureDiscount`; defaulted like
     *  `latent`, so a caller with no vector of its own is unchanged. */
    creatureDiscount: number = DEFAULT_EVAL_WEIGHTS.latentCreatureDiscount,
    /** Issue #4882 — the vector's `latentFlashCreatureDiscount`. */
    flashCreatureDiscount: number = DEFAULT_EVAL_WEIGHTS.latentFlashCreatureDiscount,
    /** The vector's `mana` term weights, which price the mana source a
     *  non-creature in hand becomes (`manaSourceShape`). */
    manaSourceWeights: ManaSourceWeights = DEFAULT_EVAL_WEIGHTS,
    /** True when `card` is read as the permanent it stands as (or will
     *  stand as, returning from exile) rather than a card still to be cast:
     *  a permanent IN PLAY, and every `nonCreatureBodyValue` read. */
    boardFace: boolean = card.zone === "battlefield"
): number {
    const pt = getEffectivePT(state, card, { pass });
    // On the battlefield the counters are already in `pt`; anywhere else the
    // layers read the printed body, and the entry counters are still to come.
    const entry =
        card.zone === "battlefield"
            ? { power: 0, toughness: 0 }
            : entryCounterPtDelta(tryGetDefinition(String(card.card.id ?? "")));
    // DSL-derived semantic layer (PRD #1423, issue #1426): reads the card's
    // Effect Script off the REGISTRY definition, keyed by the id that
    // survives the wire projection (`card.card` is stripped to `{ id }`) —
    // so the value is identical client- and server-side.
    //
    // The body is WRITTEN onto that pieces object rather than both spread
    // into a third: `dslLatentPiecesById` returns a fresh literal per call,
    // the body's keys are not among its own except `standingLockValue`, which
    // the body overrides last exactly as the trailing spread did, and this
    // runs per hand card per leaf — SpiderMonkey runs an object spread as a
    // self-hosted `CopyDataProperties`.
    const chars = dslLatentPiecesById(
        String(card.card.id ?? ""),
        board,
        latent
    ) as Parameters<typeof latentValue>[0];
    chars.creatureDiscount = creatureDiscount;
    chars.flashCreatureDiscount = flashCreatureDiscount;
    // Issue #5012 — CR 601.3b / 702.8a: a held creature a battlefield
    // permission lets its holder cast as though it had flash enters at
    // instant speed like a printed-flash one. A permission covers a HAND
    // cast alone (`collectCastPermissions`), so an exiled Adventure is
    // not scanned; nor is a creature with printed flash or an `aiValue`
    // (which `latentValue` returns before reading the flag) — the hand
    // term runs per leaf. In hand the holder is the owner (CR 400.3).
    chars.castAsThoughFlash =
        card.zone === "hand" &&
        isCreature(card) &&
        !card.staticAbilities.includes("flash") &&
        getInstanceAiValue(card) === undefined &&
        hasCastPermissionFlash(state, card.ownerId, card);
    chars.isCreature = isCreature(card);
    chars.power = pt.power + entry.power;
    chars.toughness = pt.toughness + entry.toughness;
    chars.manaValue = manaValue(getInstanceManaCost(card));
    chars.staticAbilities = card.staticAbilities;
    chars.aiValue = getInstanceAiValue(card);
    // Issue #5163 (ADR 0151) — a standing lock IN PLAY is measured: the
    // board term and `permanentRealisedValue` carry its worth beside this
    // body (`restrictionSourceWorth`), so the body drops the Latent Floor
    // exactly as the hand face does, and the two faces are one number.
    if (card.zone === "battlefield" && isStandingLockInstance(card)) {
        chars.standingLockValue = 0;
    }
    // CR 605.1a — a mana source IN PLAY is the `mana` term's
    // (`manaSourceTermFor`): its body leaves out what its hand face credits
    // for the source, so casting it moves the evaluation by that term's
    // credit less the hand worth spent, never by the source twice.
    if (card.zone === "battlefield") chars.manaSourceShape = undefined;
    // CR 603.6a — an ETB Ability is spent on entering: the board face of a
    // non-creature leaves out what its hand face credits for it, as a
    // creature's realized reading does. A body returning from exile is read
    // the same way: `pendingReturnsWorth` credits its ETB on its own.
    if (boardFace) chars.dslEtbAbilityValue = undefined;
    chars.manaSourceWeights = manaSourceWeights;
    return latentValue(chars);
}

/** Issue #5163 — `declaresStandingLock` off the registry id that survives the
 *  wire projection. */
function isStandingLockInstance(card: CardInstanceState): boolean {
    const id = String(card.card.id ?? "");
    const def = tryGetDefinition(id);
    if (def == null) return false;
    // Issue #5362 — a damage shield is measured the same way: its worth on
    // this board rides the same lens, so hand and board faces agree.
    if (declaresDamageShield(def)) return true;
    // Issue #5363 — and so is a spell cost modifier.
    if (declaresSpellCostModifier(def)) return true;
    if (!declaresCombatRestrictionStaticEffect(id)) return false;
    return declaresStandingLock(def);
}

/** Issue #5362 — a permanent's whole standing margin on this board: its
 *  restrictions (`standingLockMargin`) plus its replacement effects
 *  (`replacementStandingWorth`) plus its spell cost modifiers
 *  (`costModifierStandingWorth`, issue #5363) — the last two counted once,
 *  the source's own credit being all a removal takes away. One function
 *  behind the board term's lens, the hand face and `permanentRealisedValue`. */
function standingMargin(
    state: GameState,
    perm: CardInstanceState,
    weights: EvalWeights,
    pass: Layer7Pass
): number {
    return (
        standingLockMargin(state, perm, weights, pass) +
        replacementStandingWorth(state, perm, weights, pass) +
        costModifierStandingWorth(state, perm, weights)
    );
}

/** The latent board lens for one card in `player`'s hand, or `undefined` when
 *  the card has no registry definition to read target requirements from (a
 *  token, an off-registry card). */
function latentBoardFor(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState,
    weights: EvalWeights,
    seat: SeatView,
    pass: Layer7Pass
): LatentLens | undefined {
    const def = tryGetDefinition(String(card.card.id ?? ""));
    if (!def) return undefined;
    const lens = makeLatentBoardLens(
        {
            state,
            casterId: player.id,
            card,
            def,
            weights,
            pass,
            // A HELD answer does not relieve a tax on its holder's own spells
            // (CR 601.2f): the tax stands until the answer resolves, and
            // casting the answer pays it too, out of the coming turn's mana.
            // The relief is booked on the board of the line that casts it
            // (the source's `permanents` credit gone), so the hand face of
            // the answer prices the victim WITHOUT that part — otherwise the
            // held answer cancels the tax it leaves standing, and a line
            // that keeps the tax reads as good as one that removes it.
            realisedLoss: (perm) =>
                permanentRealisedValue(state, perm, weights, pass) -
                costModifierTaxOnHolder(state, perm, player.id, weights),
            returnedWorth: (perm) =>
                cardValue(
                    state,
                    asReturnedToHand(perm),
                    // Issue #5163 — a standing lock handed back is a lock in
                    // hand, measured like one: on this board, where it already
                    // stands, its worth is the margin it moves here.
                    isStandingLockInstance(perm)
                        ? {
                              ...contextFreeLatentLens(weights.latent),
                              standingLockWorth: () =>
                                  standingMargin(state, perm, weights, pass),
                          }
                        : undefined,
                    weights.latent,
                    pass,
                    weights.latentCreatureDiscount,
                    weights.latentFlashCreatureDiscount,
                    weights
                ),
            aggregateLoss: (changes) =>
                sweptAggregateNetLoss(state, player.id, weights, seat, changes),
            // Issue #5163 — the board face's own reading, on the board the
            // card would leave behind (see `permanentRealisedValue`).
            standingWorth: (board, perm) =>
                standingMargin(board, perm, weights, beginLayer7Pass(board)),
        },
        contextFreeLatentLens(weights.latent)
    );
    // A held card's `if`, checked when its instruction is followed
    // (CR 608.2c), is read on the board it is held against
    // (`ai/heldPredicate.ts`).
    if (card.zone === "hand") {
        lens.predicateHolds = heldPredicateReader(state, player.id, card, def);
        lens.entryConditionHolds = heldEntryConditionReader(
            state,
            player.id,
            card,
            def
        );
    }
    return lens;
}

/** Issue #5162 — the lens `evaluate`'s hand term values `card` in
 *  `playerId`'s hand against, from that player's own seat: the production
 *  wiring, for a reader that needs a script's OWN number on this board (the
 *  hand term floors a measured reading at zero, `latentValue`). */
export function handLatentLens(
    state: GameState,
    playerId: string,
    card: CardInstanceState,
    weights: EvalWeights = DEFAULT_EVAL_WEIGHTS
): LatentLens | undefined {
    const player = state.players.find((p) => p.id === playerId);
    if (!player) return undefined;
    return latentBoardFor(
        state,
        player,
        card,
        weights,
        "own",
        beginLayer7Pass(state)
    );
}

/** One player's material score split into its weighted contributions. Each
 *  field is the term's contribution to the score, so the terms sum to the
 *  player's `playerScore`. Surfaced by `evaluateBreakdown` for the DecisionTrace
 *  debug view — seeing the per-term decomposition is what distinguishes "the
 *  draw/pump was not simulated" (the term is unchanged across choices) from a
 *  genuine evaluation. `creatures` is the summed Forge `evaluateCreature` of all
 *  creatures in play; `permanents` is the flat board-presence bonus. */
export type EvalTerms = {
    life: number;
    hand: number;
    creatures: number;
    permanents: number;
    mana: number;
    /** CR 118.3 / 122.1 (issue #3530) — the charges left on the player's FINITE
     *  mana sources: a source whose mana ability pays by removing counters from
     *  itself has a fixed number of activations in it, and each one spent is
     *  gone. Zero on every renewable board, so it moves only the positions that
     *  hold such a source. See `finiteManaUsesTermFor`. */
    finiteManaUses: number;
    /** Mana development (issue #2686): the value of the player's mana base
     *  relative to what the hand still wants to cast. See
     *  `manaDevelopmentTerm` for the calibration and the on-curve vs flooded
     *  contrast it draws. */
    manaDevelopment: number;
    /** Issue #3532 — how much of the colour this seat NEEDS its own mana base
     *  can supply, as a fraction in [0, 1] times `colorCoverageWeight`. The
     *  demand is the hand's costs for the seat whose hand may be read and the
     *  observed evidence (`ai/observedColors.ts`) for the seat whose hand never
     *  may be, so the margin between the two seats prices colour DENIAL on one
     *  side and colour SCREW on the other. See `ai/colorCoverage.ts`. */
    colorCoverage: number;
    /** Reactive flexibility (ADR 0021 slice 1): bounded option-value bonus for
     *  holdable instants in hand the player can afford to cast this turn, PLUS
     *  (issue #1890 item 3) permanents offering a live, affordable instant-speed
     *  activated option. One shared cap across both halves. */
    flexibility: number;
    /** Issue #8701 — the held instant-speed cards this player tapped below
     *  before its own combat, priced negative. Zero outside the active
     *  player's pre-combat steps. See `combatReserveTerm`. */
    combatReserve: number;
    /** Issue #8701 — this turn's land drop made untapped on an idle turn while
     *  an enters-tapped land waits in hand, priced negative. Zero on every
     *  other position. See `landTempoTerm`. */
    landTempo: number;
    /** CR 104.3c / 704.5b — how close this player is to LOSING to an empty
     *  library. Zero (exactly) above `deckingHorizon`, so it cannot move a
     *  position that is not near decking; steeply negative as the library
     *  runs out. See `libraryTerm`. */
    library: number;
    /** CR 704.5c (issue #5153) — how close this player is to LOSING to poison
     *  counters. Zero (exactly) with no poison, so a game with no infect in it
     *  is untouched; steeply negative as the counters near ten. See
     *  `poisonTerm`. */
    poison: number;
    /** CR 107.14 / 122.1 (issue #9694) — the energy counters this player
     *  holds, a spendable pool. Zero (exactly) with no energy. See
     *  `energyTerm`. */
    energy: number;
    /** CR 702.138 — worth of the cards in this player's own graveyard while a
     *  permanent they control makes that graveyard castable. Zero (exactly)
     *  with no such engine on the battlefield. See `graveyardEngineTerm`. */
    graveyard: number;
    /** Issue #3042 — worth of the cards in this player's graveyard that the
     *  player can actually REACH: recover with recursion they hold, or use
     *  from the graveyard itself. Exactly zero for a graveyard with no
     *  reachable payoff, which is every ordinary one. See
     *  `graveyardReachTerm` and `ai/graveyardReach.ts`. */
    graveyardReach: number;
    /** The mana this player's board-conditional mana sources are still short
     *  of (an Urza land before the other two are in play), each unit taken
     *  at `manaSetDecay` per zone move its missing pieces are away, a held
     *  search shortening a library piece by one. Exactly zero on a board with
     *  no such source. See `boardConditionalManaShortfall`. */
    manaSet: number;
    /** ADR 0186, Decision 1 (issue #10862) — what the generated vector's
     *  columns counted on this player's side are worth under the weight table
     *  the evaluation was handed (`EvalWeights.generatedWeights`). Exactly
     *  zero with no table, which is every evaluation outside a search variant
     *  that supplies one. See `generatedCorrectionFor`. */
    generated: number;
};

/** The colour units `player` can pay with RIGHT NOW — their floating pool plus
 *  every mana their untapped permanents could produce (issue #3531). One census
 *  per `evaluate` call per player; every castability question in this file is
 *  then asked of it through `canPayCost`.
 *
 *  It REPLACES the scalar `availableManaFor` proxy (`manaValue(cost) <= n`) the
 *  `mana` term, the flexibility term and the castability gates used to share.
 *  That proxy could not see colour, so a Lightning Bolt held with three Islands
 *  scored as a live reactive option and a combat trick the opponent's board
 *  could not cast was predicted anyway. It also carried the issue-#2247
 *  asymmetry — an untapped source counted exactly 1 whatever its real output,
 *  while pool mana counted per unit, so tapping a Sol Ring and floating the
 *  surplus read as a GAIN. Both are gone: `manaUnitsFor` counts one unit per
 *  mana a source actually taps for (CR 605.1a), so a Sol Ring is two units
 *  tapped or untapped and the float is no longer a free +1.
 *
 *  `memo` (issue #4461) is the evaluation's own: the combat terms ask the
 *  same seat's census again, and read it from there. */
function availableManaUnitsFor(
    state: GameState,
    player: PlayerState,
    memo?: ManaCensusMemo
): ManaCensus {
    return censusOf(state, player, memo);
}

/** How many MANA SOURCES `player` controls, tapped or not (CR 502.3, issue
 *  #3377) — the `mana` term's MATERIAL half, as against
 *  `availableManaUnitsFor`'s "what can I spend right now".
 *
 *  The distinction is the whole fix. `terms.mana` used to be the untapped
 *  count, so tapping four lands to activate an ability read as losing
 *  `4 × manaWeight` = 48 points of material — and it is not material that was
 *  lost, because every source untaps in its controller's next untap step. The
 *  measured consequence (issue #3377, from a real DecisionTrace): putting a
 *  permanent +1/+1 counter on a creature scored 25 points WORSE than passing
 *  — `creatures` +29 against `mana` −48 and `flexibility` −6 — so the material
 *  tie-break refused every mana-costed activation whose payoff was smaller
 *  than the sources it tapped. Which is nearly all of them.
 *
 *  What the untapped count was really measuring is the OPTION to act this
 *  turn, and `flexibilityTerm` already prices that, off the same
 *  available-mana census. Counting sources here leaves the two terms
 *  saying different things instead of one saying both badly.
 *
 *  The land-drop invariant (issue #149) is preserved exactly: playing a land
 *  still ADDS a source, so the delta stays −cardValue(land) + permanentWeight
 *  + manaWeight = −8 + 5 + 12 = +9 at the default vector. Tapping one no
 *  longer moves the term at all.
 *
 *  The floating POOL is deliberately not counted here: it empties at the end
 *  of every step and phase (CR 500.5), so it is the least durable thing on the
 *  board. It stays in `availableManaUnitsFor`, where "can I pay for this right
 *  now" is the question being asked. */
function manaSourceTermFor(
    state: GameState,
    player: PlayerState,
    weights: EvalWeights,
    pass: Layer7Pass
): number {
    let total = 0;
    const permList = player.battlefield;
    for (let i = 0; i < permList.length; i++) {
        const perm = permList[i];
        if (!hasManaAbility(perm, undefined, player.battlefield)) continue;
        // CR 118.3 (issue #3530) — a FINITE source is priced by its remaining
        // charges instead, in `finiteManaUses`. Not as WELL as: this weight is
        // the price of a source that comes back every untap step, and a
        // depletion land does not. Topping one up with the other made a
        // two-use land worth ~1.7x a Forest — measured — and would have the Bot
        // spend its land drop on the depletion land every time (PR #3566 review
        // finding 1). The flat `permanentWeight` stays: the permanent IS there.
        if (finiteManaUsesRemaining(perm) > 0) continue;
        total += standingManaSourceWeight(perm.isTapped, weights);
        // Issue #5163 — CR 502.3: a source an untap lock keeps from
        // untapping (Winter Orb beyond its cap, Stasis) has lost what this
        // weight prices — that it comes back. Zero with no untap restriction.
        total -= manaSourceLockDiscount(state, perm, weights, pass);
    }
    return total;
}

/** The CHARGES left on this player's finite mana sources (CR 118.3 / 122.1,
 *  issue #3530) — the `mana` term's missing dimension.
 *
 *  `manaSourceTermFor` above reads one of two values per permanent, untapped or
 *  tapped, and knows nothing about how many times a source can still be used.
 *  On a depletion land (Hickory Woodlot: "{T}, Remove a depletion counter from
 *  this land: Add {G}{G}. If there are no depletion counters on this land,
 *  sacrifice it.") that made spending a use a GAIN: measured on the issue's own
 *  board — the land at full charge, two basic lands, a two-drop in hand — the
 *  world that paid with the land scored +1.000000 above the world that paid
 *  with the two basics, exactly `manaWeight − tappedManaWeight`, because one
 *  source was tapped instead of two. Only the LAST use registered, and only as
 *  the one-off loss of the permanent when it sacrificed itself: a two-use land
 *  priced free, free, then catastrophic, when it should be half-priced twice.
 *
 *  So each remaining use is worth `finiteManaUseWeight` and spending one costs
 *  exactly that, at every charge level. This term REPLACES `mana`'s reading of
 *  such a source rather than topping it up (`manaSourceTermFor` skips it): that
 *  weight is the price of a source that comes back every untap step, and a
 *  depletion land does not come back — added on top, a two-use land priced at
 *  ~1.7x a Forest and the Bot would have spent its land drop on it every time.
 *  A renewable source contributes zero here, and `finiteManaUsesRemaining`
 *  reads the ability's own fixed `cost.removeCounter` leg, so nothing about
 *  this is card-shaped or counter-name-shaped; an ordinary board pays one
 *  cached definition lookup per permanent.
 *
 *  Tapped or untapped makes no difference here, for the reason issue #3377
 *  gives about `mana`: a tapped source untaps (CR 502.3), and what this term
 *  counts is the fuel that does not come back. */
function finiteManaUsesTermFor(
    player: PlayerState,
    weights: EvalWeights
): number {
    let total = 0;
    const permList = player.battlefield;
    for (let i = 0; i < permList.length; i++) {
        const perm = permList[i];
        const uses = finiteManaUsesRemaining(perm);
        if (uses > 0) total += uses * weights.finiteManaUseWeight;
    }
    return total;
}

/** Whether `playerId` holds at least one instant-speed card it can afford to
 *  cast THIS turn (ADR 0021 slice 1 castability, reused by slice 3). The search
 *  uses this to know a player has a live reactive option — a trick to ambush a
 *  block with, a removal to hold up — when deciding whether the reactive line is
 *  worth exploring.
 *
 *  `extra` narrows the instant-speed set further (primitive reuse, issue
 *  #2248): the mover's-own-main hold nudge (`isReactiveHold` in `search.ts`)
 *  needs "at least one affordable FLASH PERMANENT" specifically, not any
 *  instant-speed card — a plain Instant's sorcery-speed dump is already
 *  covered by the existing reactive-cast prior and rollout guardrail, so
 *  reusing this predicate unfiltered there would blur a narrow nudge into a
 *  general "consider passing on my own turn" bias. Omitted, it reproduces the
 *  original unfiltered behavior every existing caller relies on.
 *
 *  `memo` (issue #4461) shares the census with whatever else reads this
 *  position — the evaluation of the same settled state, the other probes of
 *  the same tree node (see `ManaCensusMemo`). */
export function hasCastableInstant(
    state: GameState,
    playerId: string,
    extra?: (card: CardInstanceState) => boolean,
    memo?: ManaCensusMemo
): boolean {
    const player = state.players.find((p) => p.id === playerId);
    if (!player) return false;
    // COLOUR-AWARE since issue #3531: one census of what this seat can pay
    // with, then the real cost question per card. The scalar proxy this
    // replaced answered "is the hand's cheapest instant's mana value covered",
    // so a Lightning Bolt held with three Islands read as a live trick.
    const units = censusOf(state, player, memo).now;
    return player.hand.some(
        (c) =>
            hasInstantSpeed(c) &&
            (!extra || extra(c)) &&
            canPayCost(units, getInstanceManaCost(c), {
                life: player.life,
                cast: castProbeFor(state, player, c),
            })
    );
}

/** Whether `playerId` holds at least one affordable FLASH PERMANENT — a
 *  non-Instant card carrying the Flash keyword (CR 702.8) — with the mana open
 *  THIS turn to cast it (issue #2248). A thin, named wrapper over
 *  `hasCastableInstant`'s `extra` filter rather than a parallel
 *  implementation (primitive reuse) — see that function's doc for why the
 *  narrowing matters. */
export function hasCastableFlashPermanent(
    state: GameState,
    playerId: string,
    memo?: ManaCensusMemo
): boolean {
    return hasCastableInstant(
        state,
        playerId,
        (c) => !c.types.includes("Instant"),
        memo
    );
}

/** CR 603.2 + CR 603.6a — is this triggered ability, waiting on the stack,
 *  its source's own entry? An ETB Ability always is; a merged own-entry head
 *  ("enters or attacks", `firesOnOwnEntryAmongOthers`) is when the event that
 *  fired it is the entry, and is a standing ability's firing otherwise. */
function firedByOwnEntry(
    ability: Parameters<typeof isEtbAbility>[0],
    event: GameEvent | undefined
): boolean {
    if (isEtbAbility(ability)) return true;
    return (
        ability.head !== undefined &&
        firesOnOwnEntryAmongOthers(ability.head) &&
        event?.type === "PERMANENT_ENTERED"
    );
}

/** Issue #4758 — `player`'s ETB Abilities that have triggered and not yet
 *  resolved: on the stack (CR 603.3), spent from the permanent's realized worth
 *  and not yet in the state they will leave behind. Credited here, once, so
 *  the leaf neither counts a Flametongue Kavu's trigger twice nor drops it in
 *  the window between entering and resolving — the window every probe that
 *  stops short of resolution scores: a cast made with something already on
 *  the stack, or a resolution that hands the OPPONENT a choice (a discard ETB
 *  waits on the opponent's pick, CR 608.2d).
 *  Since issue #4896 the first is the normal case: the policy probe settles
 *  the opponent's choice (adversarially), so the trigger has normally
 *  resolved; a cast with an announcement underneath, or a settle that cannot
 *  finish, still stops short and is credited here.
 *
 *  An ability whose announcement named no target is worth nothing: its
 *  target requirement found no legal choice ("up to one", CR 601.2c), so it
 *  resolves doing nothing. One still AWAITING its announcement (the live
 *  `pendingTarget`, CR 603.3d) is credited, since its controller is about to
 *  pick. The gate is decided on the stack item, which snapshots its source —
 *  an evoked creature's sacrifice is charged while it waits. */
function etbAbilitiesInFlight(
    state: GameState,
    player: PlayerState,
    weights: EvalWeights,
    pass: Layer7Pass
): number {
    let total = 0;
    const itemList = state.stack;
    for (let i = 0; i < itemList.length; i++) {
        const item = itemList[i];
        if (!item.triggeredAbilityId) continue;
        if (item.castById !== player.id) continue;
        const ability = findTriggeredAbility(item, item.triggeredAbilityId);
        if (!ability || !firedByOwnEntry(ability, item.triggerEvent)) {
            continue;
        }
        const targeted =
            ability.targetRequirement !== undefined ||
            (ability.modes ?? []).some((m) => m.targetRequirement);
        const announcing = state.pendingTarget?.cardInstanceId === item.id;
        if (targeted && !announcing && (item.targets?.length ?? 0) === 0) {
            continue;
        }
        // Issue #4901 — a sacrifice of its own source is priced at the body
        // still standing on the battlefield (zero once it has left).
        const sourceId = item.triggerSourceId ?? item.id;
        const source = player.battlefield.find((p) => p.id === sourceId);
        total += dslEtbAbilityInFlightValueById(
            String(item.card.id ?? ""),
            ability.id,
            item,
            weights.latent,
            {
                worth: () =>
                    source
                        ? permanentRealisedValue(state, source, weights, pass)
                        : 0,
                route: item.escaped === true ? "escape" : "hand",
            }
        );
    }
    return total;
}

/** Issue #6334 — CR 603.7a: an exiled card a scheduled delayed trigger
 *  returns to the battlefield ("exile … return that card at the beginning of
 *  the next end step", the blink idiom — `ai/pendingReturn.ts`). Priced at
 *  zero, flickering one's own creature read as losing it for good and
 *  exiling an opposing one as killing it.
 *
 *  It comes back as a PERMANENT, with no cast to pay for: its body read as
 *  the board loop in `playerTerms` reads one standing there, plus its ETB
 *  Abilities at their full value against THIS board
 *  (`dslEtbAbilityValueById`) — they fire on entering, and their targets are
 *  chosen among the permanents standing now. Credited to the player it
 *  returns under, in the term its body would read on the battlefield; the
 *  mana base it restores is read by `playerTerms`' aggregates
 *  (`stateWithPendingReturns`).
 *
 *  Discounted for the wait by exactly one thing: a creature the defending
 *  player gets back only after a combat still ahead this turn misses that
 *  combat's blocks (`returnMissesBlocks`), and loses its block share — the
 *  price a "can't block" restriction puts on the same body
 *  (`creatureBlockShareRaw` × `cannotBlockShare`). Without it a Flickerwisp
 *  exiling the opponent's only blocker before its controller's attack read
 *  as a no-op, exactly like exiling their land. */
function pendingReturnsWorth(
    state: GameState,
    player: PlayerState,
    weights: EvalWeights,
    seat: SeatView,
    pass: Layer7Pass
): { creatures: number; permanents: number } {
    const worth = { creatures: 0, permanents: 0 };
    const entries = pendingBattlefieldReturns(state);
    for (let i = 0; i < entries.length; i++) {
        const { card, to, timing } = entries[i];
        if (to !== player.id) continue;
        // CR 702.26d — phasing in is not entering: no enters ability fires.
        const etb =
            timing === PHASE_IN_RETURN
                ? 0
                : dslEtbAbilityValueById(
                      String(card.card.id ?? ""),
                      latentBoardFor(state, player, card, weights, seat, pass),
                      weights.latent
                  );
        worth.permanents += weights.permanentWeight;
        if (isCreature(card)) {
            worth.creatures +=
                evaluateCreature(state, card, weights.latent, pass, weights) +
                etb -
                missedBlockDiscount(state, card, to, timing, weights, pass);
        } else if (!isLand(card)) {
            worth.permanents +=
                nonCreatureBodyValue(state, card, weights, pass) + etb;
        } else {
            worth.permanents +=
                landStandingAbilityValue(state, card, weights, pass) + etb;
        }
    }
    return worth;
}

/** Issue #9728 — CR 113.6b: the cards a card waiting in exile on its own
 *  counter-paced upkeep trigger will put onto the battlefield when its last
 *  counter comes off (`ai/exileWaitingPayoff.ts`), credited to the player each
 *  one enters under. Priced at zero, casting such a card read as mana spent
 *  for nothing; credited to each card's owner, a symmetric payoff is signed by
 *  the board it will meet.
 *
 *  Each card is read as `pendingReturnsWorth` reads a returning one — its
 *  body as it would stand on the battlefield — and discounted for the wait the
 *  way a hand card waiting on its owner's mana is (`deploymentShare`): one
 *  share of `deploymentDelayDecay` per upkeep still to come. No ETB Ability is
 *  read: its targets are chosen on a board turns away. */
function exileWaitingReturnsWorth(
    state: GameState,
    player: PlayerState,
    weights: EvalWeights,
    pass: Layer7Pass
): { creatures: number; permanents: number } {
    const worth = { creatures: 0, permanents: 0 };
    const entries = exileWaitingReturns(state);
    for (let i = 0; i < entries.length; i++) {
        const { card, to, wait } = entries[i];
        if (to !== player.id) continue;
        const share = deploymentShare(wait, weights.deploymentDelayDecay);
        worth.permanents += weights.permanentWeight * share;
        if (isCreature(card)) {
            worth.creatures +=
                evaluateCreature(state, card, weights.latent, pass, weights) *
                share;
        } else if (!isLand(card)) {
            worth.permanents +=
                nonCreatureBodyValue(state, card, weights, pass) * share;
        } else {
            worth.permanents +=
                landStandingAbilityValue(state, card, weights, pass) * share;
        }
    }
    return worth;
}

/** Issue #7791 — the block share a returning creature misses this turn
 *  (see `pendingReturnsWorth`), zero unless `returnMissesBlocks`. */
function missedBlockDiscount(
    state: GameState,
    card: CardInstanceState,
    to: string,
    timing: PendingReturn["timing"],
    weights: EvalWeights,
    pass: Layer7Pass
): number {
    if (!returnMissesBlocks(state, { card, to, timing })) return 0;
    const pt = getEffectivePT(state, card, { includeTemporary: false, pass });
    return (
        weights.cannotBlockShare *
        creatureBlockShareRaw(Math.max(0, pt.toughness), card.staticAbilities)
    );
}

/** Issue #7791 — `player`'s seat on the board its pending returns restore
 *  (`stateWithPendingReturns`), or `undefined` when nothing returns to it. */
function restoredSeat(
    state: GameState,
    player: PlayerState
): { state: GameState; player: PlayerState } | undefined {
    if (!pendingBattlefieldReturns(state).some((r) => r.to === player.id)) {
        return undefined;
    }
    const restored = stateWithPendingReturns(state);
    const seat = restored?.players.find((p) => p.id === player.id);
    return restored && seat ? { state: restored, player: seat } : undefined;
}

/** Issue #7791 — the `mana` term's price of the mana sources a pending
 *  return gives back to `player`: each one as an untapped renewable source
 *  (CR 110.5b, CR 502.3), as `manaSourceTermFor` prices one standing there.
 *  Read off the restored board so a land in temporary exile is not a source
 *  lost for good while its `permanents` presence is credited back. */
function returningManaSourcesTerm(
    restored: PlayerState,
    returningIds: ReadonlySet<string>,
    weights: EvalWeights
): number {
    let total = 0;
    const permList = restored.battlefield;
    for (let i = 0; i < permList.length; i++) {
        const perm = permList[i];
        if (!returningIds.has(perm.id)) continue;
        if (!hasManaAbility(perm, undefined, restored.battlefield)) continue;
        if (finiteManaUsesRemaining(perm) > 0) continue;
        total += weights.manaWeight;
    }
    return total;
}

/** Activation cost legs the board-side flexibility term is willing to price.
 *
 *  A permanent's activated ability is a "held option" in the same sense a held
 *  instant is only when using it spends nothing but mana and the source's own
 *  tap. Every other leg — a sacrifice, a discard, a graveyard exile, a counter
 *  removal, life — is a real resource, so the ability is not free to hold and
 *  its payability needs the activation cost planner (`enumerateActivationCostPicks`,
 *  `moves.ts`), which this leaf-heuristic must not re-implement.
 *
 *  Expressed as an ALLOWLIST over the cost's own keys, deliberately: a cost leg
 *  added to `ActivatedAbility` in future then drops the credit (fail closed)
 *  instead of silently inflating it, which a hand-written list of `if
 *  (cost.sacrifice) return false` checks would do. */
const FLEX_FREE_COST_KEYS: ReadonlySet<string> = new Set(["mana", "tap"]);

function isFreeToHoldCost(cost: ActivatedAbility["cost"]): boolean {
    const entries2 = Object.entries(cost);
    for (let i = 0; i < entries2.length; i++) {
        const [key, value] = entries2[i];
        if (value === undefined) continue;
        if (!FLEX_FREE_COST_KEYS.has(key)) return false;
    }
    return true;
}

/** The ability ids of `perm` that `player` has ANNOUNCED and that are still on
 *  the stack (CR 602.2a) — the option is in flight: neither still held, nor yet
 *  realized into the position.
 *
 *  Identified by instance id because an activated ability's stack item IS a
 *  snapshot of its source (`buildActivatedAbilityStackItem`, `gre/activationCommit.ts`),
 *  carrying the same `id`; `abilityId` distinguishes it from a triggered ability's
 *  item, and `castById` from an activation the OPPONENT made off this permanent
 *  (CR 113.3c — "any player may activate"). */
function activationsInFlight(
    state: GameState,
    player: PlayerState,
    perm: CardInstanceState
): ReadonlySet<string> {
    const out = new Set<string>();
    const itemList = state.stack;
    for (let i = 0; i < itemList.length; i++) {
        const item = itemList[i];
        if (item.abilityId === undefined) continue;
        if (item.id !== perm.id) continue;
        if (item.castById !== player.id) continue;
        out.add(item.abilityId);
    }
    return out;
}

/** Whether `perm` offers `player` an instant-speed activated option that is
 *  still THEIRS — live and affordable, or already announced and awaiting
 *  resolution. The board-side mirror of `hasInstantSpeed` (issue #1890 item 3).
 *
 *  Per-card-agnostic by construction: the only inputs are the ability's declared
 *  TIMING (through `isDeferrableStackAbility`, the shared authority), its cost
 *  shape, and board state. `hasNonManaActivatedAbility` is the gate for "this
 *  source does something beyond producing mana" — the same predicate the
 *  auto-tapper uses to know a source is dual-purpose, so the two can never
 *  disagree, and it already returns false for a permanent stripped of its
 *  abilities (CR 613.1f, Titania's Song).
 *
 *  **Why an ANNOUNCED option still counts** (and this is load-bearing, not
 *  generosity): the term prices whether the player still owns the option, and it
 *  must price it exactly ONCE — at the moment the effect actually enters the
 *  position. An ability on the stack has been paid for but has not resolved, so
 *  the leaf shows the source tapped AND shows no payoff. Dropping the credit
 *  there charges for the spend twice, and the second charge is an artefact of the
 *  1-ply horizon rather than anything about the position.
 *
 *  That artefact is not hypothetical. `policyValue` resolves one stack item, and
 *  a resolution that SUSPENDS on a mid-resolution choice (CR 601.2b / 608.2 —
 *  Mother of Runes picks a colour) yields no payoff at that depth by
 *  construction. Measured on the issue-#1890 reactive fixture (opponent's Bolt on
 *  the stack aimed at Mother, the bot holding priority): without the in-flight
 *  clause, `pass` scored 192.5 and the activation 186.5 — a deficit of exactly
 *  `W_FLEX`, so `selectRolloutMove`'s exact-equality argmax dropped the
 *  activation out of the bucket entirely and NO rng value could return it. That
 *  is the regression this term was held back to avoid, arriving through the
 *  one door the stack-payoff fix does not shut.
 *
 *  Every remaining check is FAIL CLOSED — an option this function cannot prove
 *  is live scores no flexibility. The first two are properties of the ability
 *  itself, so they apply announced or not:
 *
 *    * `activateFromHand` / `activateFromGraveyard` (CR 113.6) — the ability
 *      functions from another zone, so it is not an option this permanent offers.
 *    * `activatableByOpponentsOnly` (CR 602.1) — an ability only the OPPONENT
 *      may activate is not this player's option to hold.
 *
 *  A target requirement — static or a dynamic `getTargetRequirement` closure —
 *  is not a gate here: this leaf heuristic never asks whether a target exists
 *  for a static one, so it asks it for no dynamic one either: the enumerator
 *  resolves the closure (`abilityTargetRequirement`) and offers the ability, so
 *  the two shapes are credited alike.
 *
 *  The rest are AVAILABILITY, which an announced ability has already cleared —
 *  it is on the stack, so re-testing them would reject the very state the
 *  in-flight clause exists to credit (its `oncePerTurn` tally is already
 *  incremented, its `{T}` source already tapped):
 *
 *    * a `canActivate` closure that fails (CR 602.5), evaluated through
 *      `activationPreconditionViolation` — the predicate the enumerator and
 *      the mutation share.
 *    * a per-turn cap already reached (CR 602.5, read inside that same
 *      predicate through `activationCap`) and an already-animated
 *      `animatesSelf` manland (CR 611.1) — spent options, not held ones.
 *    * `controllerTurnOnly` off-turn — not activatable in the very window the
 *      credit is about.
 *    * a `{T}` leg with the source tapped or summoning-locked (CR 302.1).
 *    * a mana cost the player cannot currently cover. */
function hasFlexibleActivation(
    state: GameState,
    player: PlayerState,
    perm: CardInstanceState,
    units: ManaUnits,
    life: number
): boolean {
    // The shared "does something beyond producing mana" authority (CR 605.1a) —
    // the same predicate the auto-tapper uses, never a parallel copy.
    //
    // It walks the post-layer ability set, and the loop below walks it again:
    // two allocations per candidate permanent per `evaluate` call on the ISMCTS
    // hot path (issue #1920 review, finding 5, measured there at ~+8%). Folding
    // the two into one walk was tried and REVERTED — measured interleaved over
    // 50k `evaluate` calls with 10 permanents a side, three pairs: 6397/5568/6543
    // ms before against 6391/5753/5965 after, a ~2% mean difference inside a
    // ~1000 ms run-to-run spread on this shared machine. The cost is the
    // board-side loop EXISTING on the hot path at all, not the double walk, so
    // the redundancy buys clarity for nothing measurable and the simpler shape
    // stays.
    if (!hasNonManaActivatedAbility(perm)) return false;
    const abilities = getEffectiveActivatedAbilities(perm);
    const inFlight = activationsInFlight(state, player, perm);
    for (let i = 0; i < abilities.length; i++) {
        const { ability } = abilities[i];
        if (!isDeferrableStackAbility(ability)) continue;
        if (
            ability.activateFromHand ||
            ability.activateFromGraveyard ||
            ability.activateFromExile
        )
            continue;
        // CR 602.1 — "Only your opponents may activate this ability" (Clergy of
        // the Holy Nimbus). It is not an option THIS player holds at all, and
        // `enumerateMoves` offers them none; without this gate the term credited
        // the controller for an ability only the opponent can use (issue #1920
        // review, finding 1 — the one gate this loop did not mirror from
        // `moves.ts`, and a fail-OPEN one).
        if (ability.activatableByOpponentsOnly) continue;
        if (!isFreeToHoldCost(ability.cost)) continue;
        if (inFlight.has(ability.id)) return true;
        // CR 602.5 (issue #3441) — the printed restriction, through the SAME
        // predicate `enumerateAbilityMoves` and the mutation read: a closure
        // that currently fails is not an option held, one that holds is.
        // AVAILABILITY, so after the in-flight credit: the per-turn cap it
        // reads (`activationCap` — "only once", "no more than twice") already
        // counts the announced activation.
        if (activationPreconditionViolation(state, perm, ability) !== null) {
            continue;
        }
        // CR 717.2a (issue #3234) — the class level gates. Mirrors
        // `enumerateAbilityMoves`: an ability this permanent's level does not
        // admit is not an option the controller holds, so it must not credit
        // the hold-priority term either.
        if (classLevelActivationViolation(perm, ability) !== null) continue;
        // CR 702.142a (Boast, issue #2375) — "Activate only if this creature
        // attacked this turn". Mirrored from `moves.ts`' enumerator for the
        // same reason every other gate in this loop is: a flexible-activation
        // credit for an ability the enumerator will never offer is a
        // fail-OPEN valuation of an option the player does not hold.
        if (
            ability.requiresAttackedThisTurn &&
            perm.hasAttackedThisTurn !== true
        ) {
            continue;
        }
        if (isAnimatedCreature(ability, perm)) continue;
        if (ability.controllerTurnOnly && state.activePlayerId !== player.id) {
            continue;
        }
        if (ability.cost.tap) {
            if (perm.isTapped) continue;
            if (isTapLockedBySummoningSickness(perm)) continue;
        }
        if (!canPayCost(units, ability.cost.mana, { life })) continue;
        return true;
    }
    return false;
}

/** The reactive-flexibility bonus for one player (ADR 0021 slice 1, issue #221;
 *  board half issue #1890 item 3).
 *
 *  Two halves, one shared budget:
 *
 *    * HAND — holdable instants the player has enough open mana to cast THIS
 *      turn — the COLOUR-AWARE question since issue #3531 (`canPayCost`
 *      against this seat's own mana units), not the mana-value proxy that
 *      credited a trick the open sources could not pay for.
 *    * BOARD — permanents offering an instant-speed ACTIVATED option that is
 *      still the player's, live or in flight (`hasFlexibleActivation`). The
 *      mirror case: every seam that expressed option value read
 *      `types.includes("Instant")`, so a battlefield Mother of Runes carried
 *      none at all.
 *
 *  Both halves are additive to the latent worth already counted elsewhere (the
 *  `hand` term's `cardValue`, the `permanents` term's board presence), so
 *  neither double-counts a body — this term prices only "can I respond, and with
 *  what, right now". Castability-gated, so a tapped-out player and a tapped-out
 *  board both score zero.
 *
 *  ONE shared `FLEX_CARD_CAP` across both halves, not one cap each: the cap
 *  exists to stop the term dominating genuine material, and two independent caps
 *  would double the ceiling it was chosen to hold.
 *
 *  The board half only became safe to ship with issue #1920. The credit is
 *  SYMMETRIC — it pays for holding the option in every window, the reactive one
 *  included — so while the search could not see an activation's payoff, it
 *  turned the exact tie between "activate in response to removal" and `pass`
 *  into a deterministic `W_FLEX`-sized loss for the activation
 *  (`selectRolloutMove`'s argmax is exact-equality). Now that the ability
 *  reaches the stack and `policyValue` resolves it, spending the option pays for
 *  itself; the pin is
 *  `convex/gre/__tests__/activationPayoffInSearch.bot.test.ts`, which asserts
 *  the activation beats `pass` by MORE than `W_FLEX` in that window. */
function flexibilityTerm(
    state: GameState,
    player: PlayerState,
    units: ManaUnits,
    weights: EvalWeights
): number {
    let castable = 0;
    const cardList = player.hand;
    for (let i = 0; i < cardList.length; i++) {
        const card = cardList[i];
        if (castable >= weights.flexCardCap) break;
        if (!hasInstantSpeed(card)) continue;
        if (
            !canPayCost(units, getInstanceManaCost(card), {
                life: player.life,
                cast: castProbeFor(state, player, card),
            })
        )
            continue;
        castable += 1;
    }
    // CR 702.143a (issue #2096) — a FORETOLD instant whose window is open is
    // exactly a holdable response, just not in hand: castable at instant
    // speed for its foretell cost, in either player's turn.
    const cardList2 = player.exile;
    for (let i = 0; i < cardList2.length; i++) {
        const card = cardList2[i];
        if (castable >= weights.flexCardCap) break;
        if (!hasInstantSpeed(card)) continue;
        if (!exileCastRoutes(state, card, player.id).includes("foretell")) {
            continue;
        }
        if (
            !canPayCost(units, getForetellCost(card) ?? {}, {
                life: player.life,
                cast: castProbeFor(state, player, card),
            })
        )
            continue;
        castable += 1;
    }
    const permList = player.battlefield;
    for (let i = 0; i < permList.length; i++) {
        const perm = permList[i];
        if (castable >= weights.flexCardCap) break;
        if (!hasFlexibleActivation(state, player, perm, units, player.life))
            continue;
        castable += 1;
    }
    return castable * weights.flexWeight;
}

/** Whether `player` is the active player with its own combat still ahead
 *  this turn (CR 500.1: beginning, precombat main, combat, …) and controls a
 *  creature that could be declared as an attacker in it (CR 508.1a). */
function combatAheadWithAttacker(
    state: GameState,
    player: PlayerState
): boolean {
    if (state.activePlayerId !== player.id) return false;
    if (
        state.phase !== "UPKEEP" &&
        state.phase !== "DRAW" &&
        state.phase !== "PRECOMBAT_MAIN"
    ) {
        return false;
    }
    const defenders = state.players
        .filter((p) => p.id !== player.id)
        .flatMap((p) => p.battlefield);
    return player.battlefield.some(
        (c) =>
            isCreature(c) &&
            validateAttackerEligibility(c, defenders, state).eligible
    );
}

/** The combat-reserve term (issue #8701): what the player gave up by spending,
 *  before its own combat, the mana a held instant-speed card needed.
 *
 *  Counts the holdable instants / flash cards in hand the player's mana BASE
 *  pays for but its open mana NOW does not — the trick it tapped below —
 *  while its own combat is still ahead and it has a creature to attack with
 *  (`combatAheadWithAttacker`). Negative: `-count × combatReserveWeight`,
 *  capped at `flexCardCap` like `flexibility`.
 *
 *  What it separates. A sorcery-speed spell cast in the precombat main phase
 *  and the same spell cast in the postcombat one tap the same lands and lose
 *  the same `flexibility` (the mana stays spent through the opponent's turn,
 *  CR 502.3). The one window only the precombat cast closes is the player's
 *  own combat — the attack the held trick would have backed — and this term
 *  is that window's price. Zero once combat has begun (a trick spent IN combat
 *  is spent in its window, not forfeited), zero after it (nothing is ahead),
 *  zero on the opponent's turn, zero with nothing to attack with, and zero for
 *  a trick the base could never have paid for. Read off the census both
 *  halves of which `evaluate` already holds — no per-card knowledge.
 *
 *  What it does NOT see: whether the spell cast instead changes the combat (a
 *  haste creature, removal of the blocker). The 1-ply probe cannot see the
 *  attack either way; the deeper tree does, and the weight keeps the term an
 *  option-value nudge the size of `flexWeight`, far under a card. */
function combatReserveTerm(
    state: GameState,
    player: PlayerState,
    census: ManaCensus,
    weights: EvalWeights
): number {
    let forfeited = 0;
    let gated: boolean | undefined;
    const cardList = player.hand;
    for (let i = 0; i < cardList.length; i++) {
        const card = cardList[i];
        if (forfeited >= weights.flexCardCap) break;
        if (!hasInstantSpeed(card)) continue;
        const cost = getInstanceManaCost(card);
        const opts = {
            life: player.life,
            cast: castProbeFor(state, player, card),
        };
        if (canPayCost(census.now, cost, opts)) continue;
        if (!canPayCost(census.base, cost, opts)) continue;
        gated ??= combatAheadWithAttacker(state, player);
        if (!gated) return 0;
        forfeited += 1;
    }
    return -forfeited * weights.combatReserveWeight;
}

/** Whether `card`, a land in `player`'s hand, would enter the battlefield
 *  tapped if played (CR 603.6d) by its OWN declaration — `entersTapped`, or an
 *  `entersTappedUnless(Controls)` condition that does not hold. An opponent's
 *  "enters tapped" replacement (Kismet) taps every land alike, so it can never
 *  separate two drops and is not read here; a pay-to-enter-untapped land
 *  (`entersTappedUnlessPay`) is the player's to keep untapped. */
function landEntersTappedFromHand(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState
): boolean {
    const cardId = (card.card as { id?: string } | undefined)?.id;
    const def = cardId ? tryGetDefinition(cardId) : undefined;
    if (
        !def ||
        (def.entersTapped !== true &&
            !def.entersTappedUnless &&
            !def.entersTappedUnlessControls)
    ) {
        return false;
    }
    return shouldEnterTapped(state, { ...card, controllerId: player.id });
}

/** Whether some non-land card in `player`'s hand is payable with the open mana
 *  `units` and would NOT be with any one of those units gone — the hand has a
 *  use for every open mana this turn. Timing-blind on purpose: the answer must
 *  not flip between the main phase and combat of one turn, or the land-tempo
 *  term below would read as a phase change. */
function handNeedsEveryOpenMana(
    state: GameState,
    player: PlayerState,
    units: ManaUnits
): boolean {
    if (units.length === 0) return false;
    const cardList = player.hand;
    for (let k = 0; k < cardList.length; k++) {
        const card = cardList[k];
        if (isLand(card)) continue;
        const cost = getInstanceManaCost(card);
        const opts = {
            life: player.life,
            cast: castProbeFor(state, player, card),
        };
        if (!canPayCost(units, cost, opts)) continue;
        for (let i = 0; i < units.length; i++) {
            const fewer = units.filter((_, j) => j !== i);
            if (!canPayCost(fewer, cost, opts)) return true;
        }
    }
    return false;
}

/** The land-tempo term (issue #8701): the price of having made this turn's
 *  land drop with an untapped land the turn had no use for, while an
 *  enters-tapped land waits in hand.
 *
 *  An enters-tapped land (CR 603.6d) costs a mana on the turn it is played; a
 *  turn whose open mana the hand cannot spend pays nothing for it. So on an
 *  idle turn the tapped land is the right drop, and the untapped one keeps
 *  its mana for a turn that needs it (CR 305.2: one drop a turn). The `mana`
 *  term cannot say so — it prices the drop it sees, an untapped source above
 *  a tapped one, and has no view of the tapped land's turn to come.
 *
 *  Live when ALL of: a land that entered this turn (`enteredOnTurn`) is still
 *  untapped, `player` holds a land that would enter tapped
 *  (`landEntersTappedFromHand`), and no card in hand needs every open mana
 *  (`handNeedsEveryOpenMana`) — the turn is idle. Its value is the tapped
 *  premium the held land will pay on entry (`manaWeight − tappedManaWeight`,
 *  the `mana` term's own) plus `landTempoWeight`, ONCE — the drop is one per
 *  turn. So on an idle turn the tapped drop beats the untapped one by exactly
 *  `landTempoWeight`, a gap whose sign holds for any positive weight. Zero
 *  the moment the new land's mana is spent, and on the next turn (`enteredOnTurn`
 *  no longer equals `state.turn`) — never a standing offset. */
function landTempoTerm(
    state: GameState,
    player: PlayerState,
    census: ManaCensus,
    weights: EvalWeights
): number {
    const idleDrop = player.battlefield.some(
        (c) => isLand(c) && !c.isTapped && c.enteredOnTurn === state.turn
    );
    if (!idleDrop) return 0;
    if (
        !player.hand.some(
            (c) => isLand(c) && landEntersTappedFromHand(state, player, c)
        )
    ) {
        return 0;
    }
    if (handNeedsEveryOpenMana(state, player, census.now)) return 0;
    return -(
        weights.manaWeight -
        weights.tappedManaWeight +
        weights.landTempoWeight
    );
}

/** The defensive keyword occurrences that reached `card` through a
 *  DURATION-SCOPED grant, in a position where nothing can currently reach it
 *  (issue #2937) — the occurrences whose flat `KEYWORD_BONUS` value
 *  `evaluateCreature` takes back. Gated on `isQuietFor`, so the list is empty
 *  while anything is on the stack, any combat damage is headed at the
 *  creature, or the opponent can pay for an answer. */
function quietDefensiveGrants(
    state: GameState,
    card: CardInstanceState
): string[] {
    const keywords = temporaryDefensiveKeywords(state, card);
    if (keywords.length === 0) return keywords;
    return isQuietFor(state, card) ? keywords : [];
}

/** The flat `KEYWORD_BONUS` value `creatureValueRaw` added for `keywords` at
 *  `power` — read off the same table that added it (`keywordBonusFor`), so
 *  the two can never drift. */
function flatBonusOf(keywords: readonly string[], power: number): number {
    let flat = 0;
    for (let i = 0; i < keywords.length; i++) {
        const keyword = keywords[i];
        flat += keywordBonusFor(keyword, power);
    }
    return flat;
}

/** The mana-development term (issue #2686) — the value of a player's mana base
 *  relative to what their hand still wants to cast.
 *
 *  CALIBRATION (the numbers the ticket asks to document). A land's flat worth
 *  today is `permanentWeight (5) + manaWeight (12) = 17`, while a 2-life gain
 *  is `2 × lifeWeight (8) = 16` — a 1-point gap, inside the rollout-noise band,
 *  so "sacrifice a land for 2 life" (Zuran Orb) ties with passing and is decided
 *  by noise. The term prices the DEVELOPMENT a land buys: a land on curve —
 *  the player has fewer lands than the largest mana value their hand still
 *  wants to reach — is worth `manaDevWeight` (12, symmetric with `manaWeight`)
 *  ON TOP of the flat 17, i.e. 29, decisively above 16. A land whose mana the
 *  hand no longer needs (the base is flooded) earns no development bonus and
 *  returns to 17 — the mana it produces has nothing to cast, so it is worth
 *  less than the cards that would use it.
 *
 *  DEMAND IS THE CURVE, NOT THE HAND. The first demand proxy was the SUM of
 *  every hand card's mana value, and a sum binds at
 *  land counts a game never reaches: a 7-card hand of average MV 3 asks for 21
 *  lands, so `min(lands, handNeed)` selected `lands` in virtually every real
 *  position, the flooded branch never fired, and the term degenerated to a flat
 *  `manaDevWeight` per land. A sum also read two 6-drops as "this player needs
 *  12 lands", which is not what being on curve means. Demand is now the largest
 *  mana value in hand — the quantity being on curve is ABOUT. It binds at the
 *  card costs a hand actually holds (nothing caps it at 7; an 8-MV card demands
 *  8 lands), it moves only when the TOP of the curve moves, and its ceiling is
 *  the curve's own top end, so no magic constant is needed.
 *
 *  CASTING IS NOT A DEVELOPMENT CHANGE. Demand is read off the
 *  hand AND the non-land permanents already on the battlefield, so a card that
 *  moves hand → battlefield simply changes which half it is counted in and the
 *  term does not move. Read off the hand alone, it did: with six lands and a
 *  4-MV creature in hand the term is `12 x min(6, 4) = 48`, and casting the
 *  creature emptied the hand and took the whole 48 away — 12 per mana value,
 *  charged for making the play the position demands. That is not a small bias
 *  inside a larger gain: the hand's latent `cardValue` and the permanent's
 *  realized worth roughly cancel across that move by design (ADR 0018), so the
 *  toll WAS the tie-break, and it pointed at holding the card. Counting the
 *  board also states the right thing: a 6-drop resolved is exactly as much
 *  proof that six lands are earning their keep as the same card held.
 *
 *  WHAT THE INVARIANT ACTUALLY IS, stated precisely: a ZONE test — "is this
 *  card still a non-token permanent you control" — not a development test.
 *  Three consequences follow, and each is a limit, not an accident:
 *
 *  - It covers PERMANENT spells only. A sorcery or instant goes hand →
 *    graveyard; a CAST one keeps counting from there
 *    (`castSpellInGraveyard`, stamped as it leaves the stack), so Wrath of
 *    God (MV 4) on six lands no longer drops the term by 12 x 4 = 48. The
 *    same stamp covers a permanent spell that never reached the
 *    battlefield — countered or fizzled (CR 701.6a): its caster paid for it
 *    exactly as for an instant, so countering a 1-drop does not also strip
 *    a land's worth of its caster's development, nor a 6-drop six. A
 *    discarded or milled card carries no stamp and still lowers demand. The
 *    stamp is not cleared on a graveyard exit other than a recast, so a cast
 *    spell returned to hand and then discarded still counts, and so does a
 *    countered creature card reanimated and then killed.
 *  - It runs between two ENDPOINTS. A spell on the stack is in neither half, so
 *    the term reads 0 mid-cast; `applyMoveInSearch` really does produce those
 *    nodes. `policyValue` settles the top of the stack before scoring a cast,
 *    so the 1-ply lookahead is clean, but a leaf reached with something still
 *    on the stack reads the gap.
 *  - A permanent LEAVING the battlefield lowers demand the same way, and the
 *    magnitude is not small: an 8-MV artifact destroyed on eight lands takes 96
 *    with it, roughly doubling the 99 the permanent itself was worth, and
 *    gaining CONTROL of an opponent's 8-drop swings the margin twice over
 *    (the loop counts permanents you CONTROL, not ones you paid for). The sign
 *    is right — a dead fatty does mean those lands have less to do — but the
 *    size is inherited from `manaDevWeight`, not measured, and no guard pins
 *    it today.
 *
 *  Also unseen, for the same zone-test reason: a face-down permanent has no
 *  mana cost (CR 708.2), so its mana value is 0 and casting a morph creature
 *  face down DOES drop the term; and `X` in a cost counts 0 from either
 *  zone (symmetric across the cast, so the invariant holds, but an X-fatty
 *  never raises the curve).
 *
 *  A card leaving the hand for the GRAVEYARD (discarded, milled)
 *  lowers demand by the same rule, and there it is simply correct: the mana
 *  that would have cast it is no longer wanted by anything — EXCEPT a card
 *  castable from there on its own (escape, flashback, retrace, an intrinsic
 *  permission), which the graveyard loop below keeps counting.
 *
 *  WHAT THIS PROXY DELIBERATELY DOES NOT SEE, and why each is left standing:
 *
 *  - HAND WIDTH. Four 2-drops read as demand 2, though that hand wants four or
 *    more lands to double-spell. A width-aware proxy is a different quantity
 *    (how fast the hand empties) and belongs to a term that models turns; the
 *    curve's top end is the half that being ON CURVE is about, and it is the
 *    half a sum destroyed. Stated as a simplification, not as settled.
 *  - THE DRAW SIDE. Drawing a card ABOVE the curve's current top end still
 *    raises the term with no land gained. That is the same statement read
 *    forwards — the hand now wants mana it did not want before — and unlike
 *    the cast side it is not an accounting error: nothing left the board's
 *    half of the count. It is a real, if blunt, "your base is now behind".
 *  - THE 17-vs-16 GAP. A flooded land is back at the flat 17 against a 2-life
 *    gain's 16 — the same 1-point tie the CALIBRATION paragraph above calls
 *    rollout noise, now reachable whenever the curve's top end sits at or below
 *    the land count. That is the intended shape (a surplus land SHOULD price
 *    near a small life swing), and the tie-break that settles it is the
 *    activation-timing rule, not this weight.
 *
 *  DEMAND IS COLOUR-AWARE. A hand card raises the curve only
 *  when the player's mana BASE can supply the COLOURS its cost demands: five
 *  Mountains develop nothing toward a held {B}{B}, and the term used to say
 *  they covered it. The question is asked of `manaUnitsFor(..., {
 *  ignoreTapState: true })` — every mana source the player controls, tapped or
 *  not — because development is about the base, not about this turn's open
 *  mana, exactly as the land count below is.
 *
 *  COLOURS ONLY, never quantity: `coversCostColors` asks whether the pips can
 *  be matched and deliberately ignores how many sources are left for the
 *  generic portion. A 6-drop in a two-land hand is precisely what two lands are
 *  still developing TOWARD — gating demand on affordability would make demand
 *  never exceed the land count, collapse `min(lands, curveTop)` to `curveTop`
 *  and delete the "you are behind on lands" half of the term.
 *
 *  A permanent already on the battlefield raises the curve UNCONDITIONALLY:
 *  it was cast, so the base demonstrably paid for it once, whatever the base
 *  looks like now.
 *
 *  Zero card names, pure, and state-only by construction. */
function manaDevelopmentTerm(
    state: GameState,
    player: PlayerState,
    base: ManaUnits,
    weights: EvalWeights,
    seat: SeatView
): number {
    // The TOP OF THE CURVE this player's mana base is for: the largest mana
    // value across the hand AND the non-land permanents already in play, never
    // the sum of them (issue #2927), and never the hand alone (issue #2928 —
    // casting is not a development change, so the card has to keep counting
    // from the zone it lands in). Lands count 0 on both sides: a land is
    // played, not cast (CR 305.1), and a card with no mana cost has mana value
    // 0 (CR 202.3a).
    let curveTop = 0;
    const raise = (c: CardInstanceState) => {
        const mv = manaValue(getInstanceManaCost(c));
        if (mv > curveTop) curveTop = mv;
    };
    // The BASE, tap state ignored — the same quantity the land count below is
    // about. Built once, then asked one colour question per hand card.
    const baseUnits = base;
    const cList = player.hand;
    for (let i = 0; i < cList.length; i++) {
        const c = cList[i];
        const cost = getInstanceManaCost(c);
        if (
            !coversCostColors(baseUnits, cost, {
                life: player.life,
                cast: castProbeFor(state, player, c),
            })
        )
            continue;
        raise(c);
    }
    // Issue #4898 — a card in the GRAVEYARD that is castable from there on its
    // OWN (CR 702.138a escape, CR 702.34a flashback, CR 702.81a retrace, an
    // intrinsic permission) is still a card this base is for: it leaves the
    // hand for the graveyard and stays castable, so dropping it from the curve
    // read casting a Titan whose hard-cast is spent on entering as losing the
    // whole term (Uro: -40 of a net +30). Same colour question as a hand card.
    // A permission another permanent or a turn-scoped grant confers is NOT
    // counted: it would raise the curve for every nonland card in a graveyard
    // under one Underworld Breach. The mechanism is `graveyardCastMechanism`'s
    // (`castCost.ts`), the one authority the enumerator and `graveyardReach`
    // share.
    const cList2 = player.graveyard;
    for (let i = 0; i < cList2.length; i++) {
        const c = cList2[i];
        // Issue #4931 — a spell that was CAST (instant/sorcery that came off the
        // stack) keeps raising the curve, unconditionally like a battlefield
        // permanent: the base paid for it once. A discarded or milled card has
        // no such flag and, unless castable on its own, lowers demand.
        if (c.castSpellInGraveyard === true) {
            raise(c);
            continue;
        }
        const mechanism = graveyardCastMechanismForMember(
            state,
            player,
            c,
            player.id
        );
        if (
            mechanism === undefined ||
            mechanism === "grant" ||
            mechanism === "permission" ||
            (mechanism === "escape" && getPrintedEscape(c) === undefined)
        ) {
            continue;
        }
        const cost = getInstanceManaCost(c);
        if (
            !coversCostColors(baseUnits, cost, {
                life: player.life,
                cast: castProbeFor(state, player, c),
            })
        )
            continue;
        raise(c);
    }
    // Every land counts — tapped or untapped — because development is about the
    // BASE the hand can draw on, not the current-turn tap state (which the
    // `mana` term already prices). Each land up to the curve's top end is
    // "earning its keep"; beyond that the base is flooded and a further land
    // unlocks nothing.
    let lands = 0;
    const cList3 = player.battlefield;
    for (let i = 0; i < cList3.length; i++) {
        const c = cList3[i];
        if (isLand(c)) lands += 1;
        // CR 708.2 — a face-down permanent has no mana cost, so it raised the
        // curve by nothing: casting a morph read as throwing away the
        // development its six-drop card stood for. What the base is still
        // developing toward is the cost of turning it face up (CR 702.37e,
        // CR 701.40b) — `faceDownTurnUpManaValue`, read only by the seat
        // that may look at the card (CR 708.5).
        else if (seat === "own" && c.faceDown === true) {
            const mv = faceDownTurnUpManaValue(c, base, player);
            if (mv > curveTop) curveTop = mv;
        }
        // A TOKEN is not the other half of a cast — nobody paid its cost, and a
        // token COPY presents the copied card's printed cost (copy.ts drops
        // `manaCostOverride`), so counting it would read 12 x MV of development
        // out of nothing while an ordinary token, having no mana cost at all
        // (CR 202.3a), reads 0.
        else if (c.isToken !== true) raise(c);
    }
    return weights.manaDevWeight * Math.min(lands, curveTop);
}

/** CR 702.37e / 701.40b — the mana value of the cheapest cost `perm` may be
 *  turned face up for whose colours `base` can supply (`coversCostColors`,
 *  the question `manaDevelopmentTerm` asks of a hand card), or 0 when it has
 *  no turn-up procedure (CR 708.2: an Illusionary Mask creature) or none
 *  this base can ever pay. Colours only, never quantity, exactly as a hand
 *  card's demand: three lands are developing TOWARD a four-mana turn-up. */
function faceDownTurnUpManaValue(
    perm: CardInstanceState,
    base: ManaUnits,
    player: PlayerState
): number {
    let best = 0;
    const costs = turnFaceUpCosts(perm);
    for (let i = 0; i < costs.length; i++) {
        const cost = costs[i];
        if (!coversCostColors(base, cost, { life: player.life })) continue;
        const mv = manaValue(cost);
        if (best === 0 || mv < best) best = mv;
    }
    return best;
}

/** CR 708.2 / 702.37e — the floor under the realized worth of a face-down
 *  creature its controller can turn face up: the latent worth of the card it
 *  is (`cardValueById` on `faceDownOf`, at the hand's creature discounts),
 *  so the cast never reads below the card it was — the counter-clock
 *  creature's rule (`nonCreatureBodyValue`). The face-down 2/2 is the whole
 *  reading otherwise, and a morph cast priced a six-drop in hand as a
 *  vanilla body. 0 when there is no turn-up cost this base can supply
 *  (`faceDownTurnUpManaValue`). Read only by the seat that may look at the
 *  card (CR 708.5); the observed seat's face-down creature stays a 2/2. */
function faceDownTurnUpFloor(
    perm: CardInstanceState,
    player: PlayerState,
    base: ManaUnits,
    weights: EvalWeights,
    seat: SeatView
): number {
    if (seat !== "own" || perm.faceDown !== true || !perm.faceDownOf) return 0;
    if (faceDownTurnUpManaValue(perm, base, player) === 0) return 0;
    return cardValueById(perm.faceDownOf, weights.latent, "hand", {
        creature: weights.latentCreatureDiscount,
        flash: weights.latentFlashCreatureDiscount,
    });
}

/** CR 606.3 — the loyalty activation a planeswalker still holds THIS turn:
 *  its controller is inside the window (`loyaltyTimingOpen`: own main phase,
 *  empty stack, holding priority) and the allowance is not spent
 *  (`loyaltyActivationsExhausted`). Its loyalty arm (`loyaltyArmValueById`)
 *  already stands for ONE turn of the walker; the turn whose activation is
 *  still unused is a second, realised before any opponent can attack it.
 *  Without it a walker read the same before and after the activation's
 *  effect landed, so a leaf on its controller's main phase priced the walker
 *  one activation short of the line that used it. 0 for a non-walker, a
 *  walker at 0 loyalty (CR 704.5i) and an `aiValue` override (which reads
 *  no arm, as in `nonCreatureBodyValue`). */
function pendingLoyaltyActivationWorth(
    state: GameState,
    perm: CardInstanceState,
    weights: EvalWeights
): number {
    if (!isPlaneswalker(perm) || currentLoyalty(perm) <= 0) return 0;
    if (getInstanceAiValue(perm) !== undefined) return 0;
    if (loyaltyActivationsExhausted(perm)) return 0;
    if (!loyaltyTimingOpen(state, perm)) return 0;
    return loyaltyArmValueById(String(perm.card.id ?? ""), weights.latent);
}

/** CR 704.5c (issue #5153) — the cost of poison counters, `libraryTerm`'s
 *  shape for the other alternate loss: quadratic in the deficit below
 *  `poisonHorizon` of the counters this player can still take before the
 *  tenth. Before it the evaluator never read `poisonCounters` at all, so a
 *  Bot at nine poison blocked and raced exactly as it did at zero.
 *
 *  NARROW SUPPORT (ADR 0070 §5): exactly zero at the horizon, which at its
 *  default (the loss threshold itself) means "holds no poison". Negative for
 *  the poisoned player, so — through `evaluate`'s my-score-minus-theirs — the
 *  opponent's poison is the Bot's own infect pressure with no special case.
 *  Takes the counter count rather than the player so the combat deltas can
 *  price poison not yet dealt (`facePrice`). */
function poisonTerm(poisonCounters: number, weights: EvalWeights): number {
    const remaining = Math.max(0, POISON_LOSS_COUNTERS - poisonCounters);
    if (remaining >= weights.poisonHorizon) return 0;
    const deficit = weights.poisonHorizon - remaining;
    return -weights.poisonWeight * deficit * deficit;
}

/** CR 107.14 / 122.1 (issue #9694) — the energy counters a player holds,
 *  priced linearly at `energyWeight`. Before it the evaluator never read
 *  `energyCounters`, so a choice between spending two energy and spending
 *  three (Galvanic Discharge into a 2/2) scored both worlds identically and
 *  the pick fell to rollout noise. NARROW SUPPORT (ADR 0070 §5): exactly zero
 *  with no energy. */
function energyTerm(player: PlayerState, weights: EvalWeights): number {
    return (player.energyCounters ?? 0) * weights.energyWeight;
}

/** The defender's loss, in margin points, from combat damage reaching them:
 *  `lifeDamage` priced linearly at `lifeWeight` (the `life` term's slope),
 *  `poison` — damage from an infect source (CR 702.90b) — as the drop it
 *  makes in their `poisonTerm`. Shared by both combat deltas so a declared
 *  infect attack is never read as life loss. */
function facePrice(
    defender: PlayerState,
    lifeDamage: number,
    poison: number,
    weights: EvalWeights
): number {
    const held = defender.poisonCounters ?? 0;
    return (
        lifeDamage * weights.lifeWeight +
        poisonTerm(held, weights) -
        poisonTerm(held + poison, weights)
    );
}

/** CR 702.138 — a graveyard is a RESOURCE while something makes it castable.
 *
 *  Underworld Breach ("Each nonland card in your graveyard has escape. The
 *  escape cost is ... plus exile three other cards from your graveyard") turns
 *  every four cards in the graveyard into roughly one more spell: the one cast,
 *  plus the `exileOtherCount` exiled to pay for it. Without this term the
 *  evaluator saw a graveyard as worth nothing at all, so filling one's OWN
 *  graveyard was pure loss — measured on the Breach probe, the bot fired Brain
 *  Freeze at the opponent for three cards and stopped, and would never mill
 *  ITSELF to make escape fodder, which is the first half of the real line.
 *
 *  NARROW SUPPORT (ADR 0070 §5): exactly zero unless the player controls a
 *  permanent whose definition declares `grantsEscapeToOwnGraveyard`, so no
 *  ordinary board is moved and the hot path pays one cached definition lookup
 *  per permanent. The arithmetic is read off the GRANT (`exileOtherCount`),
 *  never off a card name, so any future card of the same shape is priced by
 *  the same rule.
 *
 *  Deliberately NOT covered: a card carrying PRINTED escape (Uro, Phlage,
 *  Nethergoyf) with no such engine in play. That is a per-card property rather
 *  than a graveyard-wide one, and pricing it means walking the graveyard on
 *  every leaf. Left out rather than approximated.
 *
 *  Calibration note: sized so a self-mill is VISIBLE against the library it
 *  costs, not so it wins automatically. Milling the opponent stays the better
 *  leaf; self-milling only pays off through the multi-step line the search has
 *  to actually find, which is where that decision belongs. */
function graveyardEngineTerm(
    player: PlayerState,
    weights: EvalWeights
): number {
    let exileOtherCount: number | undefined;
    const permList = player.battlefield;
    for (let j = 0; j < permList.length; j++) {
        const perm = permList[j];
        // CR 613.1f — a suppressed granter is no engine to price.
        const grant = liveStaticDefinition(perm)?.grantsEscapeToOwnGraveyard;
        if (grant) {
            exileOtherCount = grant.exileOtherCount;
            break;
        }
    }
    if (exileOtherCount === undefined) return 0;
    // One cast consumes the card itself plus `exileOtherCount` others.
    const perCast = exileOtherCount + 1;
    const casts = Math.min(
        Math.floor(player.graveyard.length / perCast),
        weights.graveyardEngineCap
    );
    if (casts === 0) return 0;
    // Issue #7783 — each cast is an OPTION on a card, and an option is never
    // worth more than the card it casts: spending one (escape) trades the
    // credit for the permanent, so a flat price above the permanent's worth
    // made the Bot refuse every escape. The casts go to the best nonland
    // cards first (the grant is to nonland cards, and a pile of lands is
    // fodder, not a spell), each credited at most its own latent worth.
    const creatureDiscounts = {
        creature: weights.latentCreatureDiscount,
        flash: weights.latentFlashCreatureDiscount,
    };
    const worth: number[] = [];
    const cardList = player.graveyard;
    for (let j = 0; j < cardList.length; j++) {
        const card = cardList[j];
        if (isLand(card)) continue;
        worth.push(
            latentGraveyardValue(card, weights.latent, creatureDiscounts)
        );
    }
    worth.sort((a, b) => b - a);
    let credited = 0;
    for (let i = 0; i < Math.min(casts, worth.length); i++) {
        credited += Math.min(
            weights.graveyardEngineWeight,
            worth[i] * weights.graveyardEngineFraction
        );
    }
    return credited;
}

/** Issue #3042 — a graveyard is worth something only to a player who can
 *  REACH it. Without this term a card put into a graveyard was worth exactly
 *  zero, so a correct Entomb (bury the fatty, reanimation already in hand)
 *  evaluated as a strict loss — the hand term dropped by the tutor and nothing
 *  came back — and the whole line ranked below doing nothing past the rollout
 *  horizon.
 *
 *  THE GATE IS THE TERM (`ai/graveyardReach.ts`). Credit is conditional on a
 *  reachable payoff: recursion the player holds or controls, or the card being
 *  usable out of the graveyard on its own. With none reachable the term is
 *  EXACTLY zero — a graveyard is a dead zone by default and must evaluate as
 *  one — so every position that has no payoff scores byte-identically to
 *  before the term existed (ADR 0070 §5 narrow support). The gate is per
 *  player and symmetric: the opponent's graveyard is credited to the OPPONENT
 *  under the OPPONENT's own reach, never assumed hostile or harmless.
 *
 *  IT MUST NOT MAKE A TRADE A WASH. A creature dying already moves its full
 *  realized worth out of `creatures` (plus `permanentWeight`); returning a
 *  large slice of it here would have the bot chump-blocking and trading for
 *  free. Only `graveyardReachFraction` of each card's LATENT worth comes back,
 *  best-first and capped at `graveyardReachCap` — the payoff can be used a
 *  bounded number of times, and this term models neither the mana nor the
 *  cards that would pay for it.
 *
 *  NO DOUBLE COUNT with the hand term: `hand` prices cards in HAND, and a
 *  graveyard card is not one. Nor with `graveyardEngineTerm`: that term prices
 *  the pile's escape THROUGHPUT (how many casts the fodder supports) under a
 *  battlefield grant, and this one skips any card whose only reach is exactly
 *  that grant. */
function graveyardReachTerm(
    state: GameState,
    player: PlayerState,
    weights: EvalWeights
): number {
    const cap = weights.graveyardReachCap;
    if (player.graveyard.length === 0 || cap <= 0) return 0;
    // Cheapest gate first: a graveyard card the player's recursion can return
    // is a candidate, so the per-card castability walk is skipped for it. A
    // typed recursion ("return target artifact card") reaches its types only.
    const recursion = graveyardRecursionReach(player);
    // Issue #5012 — the graveyard card is priced at THIS vector's creature
    // discounts, the same ones the hand term applies to the copy in hand.
    const creatureDiscounts = {
        creature: weights.latentCreatureDiscount,
        flash: weights.latentFlashCreatureDiscount,
    };
    // Bounded top-K rather than value-everything-then-sort: the cap is small
    // (2 in production) and this runs per ISMCTS leaf, per player, so an
    // insertion into a `cap`-sized best list is cheaper than an array the size
    // of the graveyard plus an O(n log n) sort of it.
    const best: number[] = [];
    const cardList = player.graveyard;
    for (let j = 0; j < cardList.length; j++) {
        const card = cardList[j];
        if (
            !reachesGraveyardCard(recursion, card) &&
            !isSelfReachableInGraveyard(state, player, card)
        ) {
            continue;
        }
        // The hand term already holds it (`heldCardsWorth`).
        if (card.ownerId === player.id && returnsToHandAtOwnUpkeep(card)) {
            continue;
        }
        const value = latentGraveyardValue(
            card,
            weights.latent,
            creatureDiscounts
        );
        if (best.length === cap && value <= best[cap - 1]) continue;
        let i = best.length < cap ? best.length : cap - 1;
        while (i > 0 && best[i - 1] < value) {
            best[i] = best[i - 1];
            i -= 1;
        }
        best[i] = value;
    }
    let credited = 0;
    for (let j = 0; j < best.length; j++) {
        const v = best[j];
        credited += v;
    }
    return credited * weights.graveyardReachFraction;
}

/** The realized worth a NON-CREATURE, NON-LAND permanent contributes to its
 *  controller's `permanents` term — its latent body scaled by how much of its
 *  useful loyalty range a planeswalker currently holds (exactly 1 for
 *  everything else). Extracted (issue #3398) so the board loss a removal
 *  spell in hand is priced against reads the SAME number the board term
 *  scores, rather than a second, drifting valuation. */
function nonCreatureBodyValue(
    state: GameState,
    perm: CardInstanceState,
    weights: EvalWeights,
    pass: Layer7Pass
): number {
    // CR 702.176a (issue #1970) — a counter-clock creature is priced as the
    // creature it will be, at the price of that creature NOT YET in play
    // (`latentCreatureDiscount`, the hand's own discount): its non-creature
    // face prices the body at nothing, so the impending cast read as
    // discarding a 5/5 and the Bot passed. One discount, not one per counter:
    // the cast has already paid what the hand discount stands for — the mana
    // and the entry — so the permanent must not read below the card it was;
    // the hard cast (a creature now, undiscounted) still outranks it.
    //
    // Issue #11066 — a CONDITIONAL creature (a God below its devotion,
    // CR 700.5 / CR 611.3a) is the same body, gated by a condition rather
    // than a clock, and takes the same reading: its hand face is the
    // discounted creature with its ability scripts, and the non-creature
    // face read `base + MV` alone — neither the body nor the recurring
    // trigger it is cast for — so the cast read as ~200 points thrown away.
    if (isCounterClockCreature(perm) || isConditionalCreature(perm))
        return (
            evaluateCreature(
                state,
                asEventualCreature(perm),
                weights.latent,
                pass,
                weights
            ) * weights.latentCreatureDiscount
        );
    const worth = withEngineRead(perm, (open) =>
        cardValue(
            state,
            perm,
            open ? standingEngineLens(state, perm, weights, pass) : undefined,
            weights.latent,
            pass,
            undefined,
            undefined,
            undefined,
            true
        )
    );
    const ratio = loyaltyRealizationRatio(perm);
    if (ratio === 1 || ratio <= 0) return worth * ratio;
    // Issue #9973 — a walker's loyalty arm (`loyaltyArmValueById`, the best
    // survivable loyalty ability) stays at its own worth at ANY loyalty above
    // 0: it is what the walker does with ONE turn (CR 606.3), and the counters
    // it holds do not change that turn — they buy or cost the body turns,
    // which is what the ratio prices. Scaled with the body ABOVE the start,
    // each banked counter carried a share of the arm and Jace, the Mind
    // Sculptor's +2 outbid the Brainstorm it exists beside; scaled BELOW it,
    // every minus ability paid a share of the arm on top of the body's, and
    // the one-ply reading of Teferi's or Jace's bounce fell under `pass`. At
    // 0 the walker is gone (CR 704.5i) and so is the arm. An `aiValue`
    // override reads no arm (`latentValue` returns before it).
    const arm =
        getInstanceAiValue(perm) === undefined
            ? loyaltyArmValueById(String(perm.card.id ?? ""), weights.latent)
            : 0;
    return (worth - arm) * ratio + arm;
}

/** Issue #5576 (review) — the permanents whose standing engine is being read
 *  right now, on this synchronous call stack. */
const ENGINE_READS_IN_FLIGHT = new Set<string>();

/** Read `perm`'s worth with its engine lens `open`, unless that engine is
 *  already being read further up the stack. An each-step edict prices every
 *  permanent its sacrifice can take (`realisedLoss`), and when the engine's
 *  own source is one of them (Keldon Twilight animated by Opalescence, a
 *  creature its own "that player sacrifices a creature" can take,
 *  CR 701.21a) that price is this same valuation: the inner read takes no
 *  lens, so the source's own loss is priced without re-reading its engine
 *  and the leaf terminates. Every other permanent is read once, lens open. */
function withEngineRead<T>(
    perm: CardInstanceState,
    read: (open: boolean) => T
): T {
    if (ENGINE_READS_IN_FLIGHT.has(perm.id)) return read(false);
    ENGINE_READS_IN_FLIGHT.add(perm.id);
    try {
        return read(true);
    } finally {
        ENGINE_READS_IN_FLIGHT.delete(perm.id);
    }
}

/** Issue #5164 (ADR 0151) — the board a permanent carrying a standing
 *  engine on every player's step (`carriesEachStepEngine`, Howling Mine) is
 *  read against, from its controller's seat — the same lens its hand face
 *  takes in the `hand` term, so both read one Differential (the hand credits
 *  its share of it). So is one whose
 *  self-consuming ability can target a foreign permanent
 *  (`readsSelfConsumingOptionOnBoard`, Seal of Cleansing): its option is a
 *  fact of this board, as its hand face reads it. `undefined` for every
 *  other permanent: its board face stays context-free. */
function standingEngineLens(
    state: GameState,
    perm: CardInstanceState,
    weights: EvalWeights,
    pass: Layer7Pass
): LatentLens | undefined {
    const def = tryGetDefinition(String(perm.card.id ?? ""));
    if (
        !def ||
        !(carriesEachStepEngine(def) || readsSelfConsumingOptionOnBoard(def))
    ) {
        return undefined;
    }
    const controller = state.players.find((p) => p.id === perm.controllerId);
    if (!controller) return undefined;
    return latentBoardFor(state, controller, perm, weights, "own", pass);
}

/** Issue #5155 — the standing worth of a LAND's non-mana abilities, the
 *  land-branch counterpart of `nonCreatureBodyValue`: a Library of Alexandria
 *  or a Maze of Ith in play is worth more than the Island beside it, and the
 *  removal lens (`permanentRealisedValue`) prices its loss accordingly. A
 *  land has no latent body on the board — the `mana` term IS its body (issue
 *  #149), so this is read BESIDE that term, never instead of it, and a basic
 *  or a dual contributes exactly 0 here. Read from the registry id that
 *  survives the wire projection, like every script reading — so, exactly as
 *  `nonCreatureBodyValue` does for an artifact, it reads the PRINTED
 *  abilities: a Library under Blood Moon or an ability-stripping effect keeps
 *  its worth (the pre-existing shape of every registry-keyed reading, not a
 *  regression of this one). */
function landStandingAbilityValue(
    state: GameState,
    perm: CardInstanceState,
    weights: EvalWeights,
    pass: Layer7Pass
): number {
    // Issue #9597 — a self-consuming ability's foreign target (Strip Mine)
    // reads this board, under the same re-entry guard as an artifact's.
    return withEngineRead(perm, (open) =>
        standingAbilityValueById(
            String(perm.card.id ?? ""),
            weights.latent,
            open
                ? () => standingEngineLens(state, perm, weights, pass)
                : undefined
        )
    );
}

/** Whether `perm` is valued as a creature BODY by the BOARD term (issue
 *  #7705). The removal lens (`permanentRealisedValue`) deliberately keeps the
 *  plain `isCreature` reading: removing an animated body still takes the
 *  permanent away, and narrowing that lens moved the fitted
 *  `latent.boardRemoval` unit off its representative victim (owner decision
 *  on issue #7705 — the valuation fix is the board term's alone).
 *
 *  A creature whose creature-ness is an animation that expires this turn
 *  (`isExpiringAnimatedBody` — reverts at cleanup, CR 514.2, or at the end of
 *  combat, CR 500.5a) is worth its
 *  body only while that body can still attack or block before it reverts
 *  (`expiringBodyHasCombatUse`). Outside such a window it is not lasting
 *  board material: it is valued as the permanent it reverts to (a land's
 *  standing abilities, a non-creature's body), while the mana its animation
 *  cost stays spent — so a leaf reached after a pointless animation no longer
 *  out-scores the leaf after `pass` on the body it bought. */
function fightsAsCreatureBody(
    state: GameState,
    perm: CardInstanceState
): boolean {
    if (!isCreature(perm)) return false;
    return (
        !isExpiringAnimatedBody(perm) || expiringBodyHasCombatUse(state, perm)
    );
}

/** The permanent an expiring animated body reverts to (`revertAnimation` on a
 *  shallow copy — the live object is untouched), so a non-land one outside its
 *  combat window is valued as the artifact it becomes (Jade Statue's MV-4
 *  body), never through its animated type line. Identity for every other
 *  permanent. */
function revertedShape(perm: CardInstanceState): CardInstanceState {
    if (!isExpiringAnimatedBody(perm)) return perm;
    const shape = { ...perm };
    revertAnimation(shape);
    return shape;
}

/** A creature's realized worth on the board: its `evaluateCreature` body,
 *  unless it is scheduled to leave at an end step (`scheduledEndStepDeparture`:
 *  its own end-step trigger, CR 513.1a, or a delayed trigger removing it,
 *  CR 603.7a). Such a body is worth only what it does before then:
 *
 *   - nothing once it can no longer fight before this turn's end step
 *     (`expiringBodyHasCombatUse`, the window an expiring animation reads);
 *   - inside that window, its printed body and nothing added to it
 *     (`departingBodyAdditions`): counters, grants and anthems leave with it,
 *     so they are not lasting material, exactly as an until-end-of-turn buff
 *     is not (ADR 0020 §2). What they add to this combat is credited when its
 *     damage lands.
 *
 *  Without it an 8/3 flying Ball Lightning outvalued a 4/4 flying Grizzly
 *  Bears as the target of the same counters, though the first is gone tonight. */
function boardCreatureWorth(
    state: GameState,
    perm: CardInstanceState,
    weights: EvalWeights,
    pass: Layer7Pass
): number {
    const body = evaluateCreature(state, perm, weights.latent, pass, weights);
    const departure = scheduledEndStepDeparture(state, perm);
    if (departure === undefined) return body;
    if (departure === "this-turn" && !expiringBodyHasCombatUse(state, perm)) {
        return 0;
    }
    return body - departingBodyAdditions(state, perm, pass);
}

/** What `creatureValueRaw` credits a body for beyond its printed
 *  characteristics (base P/T, the layer-6 base keyword line): its lasting
 *  P/T modifications (CR 613.4c) and the keywords granted to it. Never
 *  negative: a body shrunk below its printed shape keeps the lower value
 *  `evaluateCreature` gave it. */
function departingBodyAdditions(
    state: GameState,
    perm: CardInstanceState,
    pass: Layer7Pass
): number {
    const pt = getEffectivePT(state, perm, { includeTemporary: false, pass });
    const counters = perm.counters ?? {};
    const now = creatureValueRaw(
        Math.max(0, pt.power),
        Math.max(0, pt.toughness),
        perm.staticAbilities,
        counters
    );
    const printed = creatureValueRaw(
        Math.max(0, perm.power ?? 0),
        Math.max(0, perm.toughness ?? 0),
        perm.baseStaticAbilities ?? perm.staticAbilities,
        counters
    );
    return Math.max(0, now - printed);
}

/** What one permanent's REMOVAL costs its controller, on `evaluate`'s own
 *  scale — the sum of every term that permanent contributes and that its
 *  destruction takes away (issue #3398):
 *
 *   - the flat board-presence weight every permanent carries;
 *   - a CREATURE's realized body (`evaluateCreature`, effective P/T through
 *     the layer system plus its realized ability scripts);
 *   - a non-creature, non-land's latent body (a Jayemdae Tome, a
 *     loyalty-scaled planeswalker);
 *   - a LAND's standing non-mana ability worth (`landStandingAbilityValue`,
 *     issue #5155 — a Library of Alexandria above an Island);
 *   - the mana term of ANY permanent with a mana ability — a land, but also a
 *     Llanowar Elves or a Sol Ring — at the same tapped/untapped split
 *     `manaSourceTermFor` uses (CR 502.3, issue #3377).
 *
 *  DELIBERATELY not counted: `manaDevelopment` (a curve-relative term that
 *  moves with the HAND, so attributing it to one land would double-count the
 *  hand it is derived from) and `flexibility` (a live-options term, not a
 *  property of the permanent). Both are per-player aggregates, not per-
 *  permanent contributions — the failure this omission avoids is a lens that
 *  prices a land above what destroying it actually moves the margin by.
 *
 *  Exported because the latent board lens (`ai/latentBoard.ts`) prices a
 *  removal spell in hand against exactly these numbers: one pass over the
 *  opponent's permanents, no probe, no second valuation authority. */
export function permanentRealisedValue(
    state: GameState,
    perm: CardInstanceState,
    weights: EvalWeights = DEFAULT_EVAL_WEIGHTS,
    /** Issue #4462 — see `evaluateCreature`. */
    pass: Layer7Pass = beginLayer7Pass(state)
): number {
    let total = weights.permanentWeight;
    if (isCreature(perm)) {
        total += boardCreatureWorth(state, perm, weights, pass);
    } else if (!isLand(perm)) {
        total += nonCreatureBodyValue(state, perm, weights, pass);
    } else {
        total += landStandingAbilityValue(state, perm, weights, pass);
    }
    // Issue #5154 — the permanent's standing worth AS a restriction source
    // (a Moat, a Pacifism, a Meekstone): what it takes from the opponent's
    // creatures minus what it takes from its controller's own. The SAME
    // function the board term adds per permanent — and it is added TWICE
    // here, because a removal moves the margin by both halves: the source's
    // own credit under `permanents` goes, AND the restricted creatures
    // recover the discount `evaluateCreature` took from them (the opponent's
    // under `creatures`, which is a loss for the source's controller; its
    // own, which is a gain — the same sign the worth already carries). So
    // `realisedLoss` of a Moat equals the margin its Disenchant actually
    // moves, as it does for a creature kill, instead of half of it.
    //
    // Issue #5163 — plus the mana axis of an untap lock, ONCE: the locked
    // sources' discount sits in their controllers' `mana` terms and nowhere
    // else (`standingLockMargin`).
    total += standingMargin(state, perm, weights, pass);
    const controller = state.players.find((p) => p.id === perm.controllerId);
    // CR 118.3 (issue #3530) — what a FINITE source's removal costs is its
    // remaining CHARGES, not a renewable source's price: destroying a depletion
    // land at full charge takes two activations away. The same substitution
    // `manaSourceTermFor` makes, so the lens and the position term price one
    // permanent identically. Zero for every renewable source, so this is a
    // no-op on the boards the lens was calibrated against.
    const charges = finiteManaUsesRemaining(perm);
    if (charges > 0) {
        total += charges * weights.finiteManaUseWeight;
    } else if (
        controller &&
        hasManaAbility(perm, undefined, controller.battlefield)
    ) {
        total += standingManaSourceWeight(perm.isTapped, weights);
        // Issue #5163 — the same lock discount `manaSourceTermFor` takes, so
        // the lens prices a locked land at what it was still worth.
        total -= manaSourceLockDiscount(state, perm, weights, pass);
    }
    return total;
}

/** The exiled cards `player` holds a play permission for, in any player's
 *  exile (CR 400.7 — the grant may be cross-player): one OPEN now, read
 *  through `exileCastPermitted`, the one authority the enumerator and the
 *  payment path share — or one whose window opens on a LATER turn and stays
 *  open from then. Both halves are ONE question, `exileCastLatent`
 *  (issue #7587), which the search's banking tie-break
 *  asks too:
 *    - a foretold card (Foretell, CR 702.143a: "after the current turn has
 *      ended");
 *    - a plotted card (Plot, CR 702.170d);
 *    - a warped card (Warp, CR 702.185a);
 *    - a suspended card, played free when its last time counter is removed
 *      (Suspend, CR 702.62a — no permission is stamped, `exileCastOpensLater`
 *      reads the counters).
 *  Such a card is latent material from the moment it is
 *  exiled, exactly like the hand card it was; priced at zero until its window
 *  opened, the special action that exiles it read as throwing the card away
 *  and the Bot never took it. A board condition on a future window is not
 *  re-read: the future board is unknown, and the card is latent either way. */
function playableExileCards(
    state: GameState,
    player: PlayerState
): CardInstanceState[] {
    return state.players.flatMap((owner) =>
        owner.exile.filter(
            (c) =>
                // CR 406.3 — a face-down sentinel (an opponent's foretold
                // card on the client Bot's wire view) is not a card whose
                // worth this view can read.
                (c.card as { id?: string }).id !== FACE_DOWN_CARD_ID &&
                // CR 702.99a — an encoded card is a spell its creature's
                // controller holds as long as the creature stays.
                (exileCastLatent(state, c, player.id) ||
                    isEncodedForController(state, c, player.id)) &&
                // A land is PLAYED, never cast (CR 305.9): a cast-only grant
                // on one is unusable, so it counts only under a play grant —
                // the same test `resolvePlayLandSourceZone` makes — and only
                // while that play can still happen before the grant lapses.
                (!isLand(c) ||
                    (c.castableFromExileIncludesLand === true &&
                        exileLandPlayableBeforeLapse(state, c, player)))
        )
    );
}

/** The phases of a turn in which its active player still has a main phase
 *  ahead or under way — where a land can yet be played (CR 305.1, 505.1). */
const LAND_PLAY_PHASES_AHEAD: ReadonlySet<GameState["phase"]> = new Set([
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
]);

/** Whether a land in exile under a land-inclusive play grant can still be
 *  played before that grant lapses. A persistent grant always can (a later
 *  turn's drop plays it). A grant THIS turn's cleanup revokes (CR 514.2,
 *  "you may play that card this turn") can only while `player` is the active
 *  player with a main phase still ahead and a land drop still open (CR 305.1,
 *  305.2): once the drop is spent the card is dead material, and a land in
 *  hand spent before it is the land the turn wasted. */
function exileLandPlayableBeforeLapse(
    state: GameState,
    card: CardInstanceState,
    player: PlayerState
): boolean {
    if (!exileGrantLapsesAtCleanup(state, card)) return true;
    return (
        state.activePlayerId === player.id &&
        LAND_PLAY_PHASES_AHEAD.has(state.phase) &&
        isLandDropOpen(state, player)
    );
}

/** Which seat `playerTerms` is being asked about, RELATIVE TO THE VIEWER
 *  (issue #3532). Every caller evaluates a position from one player's point of
 *  view and asks for both seats' terms, so the distinction is always available
 *  and never guessed.
 *
 *  It exists for exactly one reason: the hidden-information boundary. `own` may
 *  read the hand; `observed` may not — not even the determinized sample the
 *  search holds (PRD #3526's central non-goal). Only `colorCoverage` honours it
 *  today; the older `hand` term prices the determinized sample on both seats,
 *  which is its own pre-existing question and not one this seat flag changes. */
type SeatView = "own" | "observed";

function otherSeat(seat: SeatView): SeatView {
    return seat === "own" ? "observed" : "own";
}

/** The per-player AGGREGATE terms of the mana base — the ones no single
 *  permanent owns, so `permanentRealisedValue` leaves them out. */
function baseAggregateTerms(
    state: GameState,
    player: PlayerState,
    weights: EvalWeights,
    seat: SeatView,
    base: ManaUnits
): Pick<EvalTerms, "manaDevelopment" | "colorCoverage"> {
    return {
        // The mana-development term prices the base against the hand's
        // castability (issue #2686) — additive to `mana`, never a replacement
        // for it, and zero on any board whose land count already covers the
        // hand's mana needs.
        manaDevelopment: manaDevelopmentTerm(
            state,
            player,
            base,
            weights,
            seat
        ),
        // Colour coverage (issue #3532) — the same `base` census, asked the
        // colour question instead of the count one: what fraction of the
        // colours this seat needs can its own mana base actually produce. The
        // two seats differ only in where the DEMAND comes from, which is the
        // hidden-information boundary — see `ai/colorCoverage.ts`.
        colorCoverage:
            weights.colorCoverageWeight *
            (seat === "own"
                ? ownHandColorCoverage(player, base)
                : observedColorCoverage(state, player, base)),
    };
}

/** Issue #4874 — the `AggregateLoss` the latent board lens prices a sweep
 *  with: `baseAggregateTerms` read on `state` and on the position the sweep
 *  leaves behind, through the same census and the same two terms
 *  `playerTerms` scores. The "after" position is a SHALLOW copy with only the
 *  swept players' zones replaced — the opponent seat's colour evidence reads
 *  the whole state (`observedColorCoverage`), so filtering one player object
 *  alone would price a coverage the resolution never realises.
 *
 *  The caster (`casterId`) reads in `seat`, every other player in the other
 *  one, exactly as `playerTerms` would score them from the caster's side —
 *  a two-seat reading, as `evaluateBreakdown`'s own `me` / `opp` is. */
function sweptAggregateNetLoss(
    state: GameState,
    casterId: string,
    weights: EvalWeights,
    seat: SeatView,
    changes: ReadonlyMap<string, SweepZoneChange>
): number {
    const after: GameState = {
        ...state,
        players: state.players.map((p) => {
            const change = changes.get(p.id);
            if (!change) return p;
            const { leaving, returned } = change;
            return {
                ...p,
                battlefield: p.battlefield.filter((c) => !leaving.has(c.id)),
                hand: p.hand.concat(returned),
            };
        }),
    };
    const aggregate = (s: GameState, p: PlayerState, view: SeatView) => {
        const t = baseAggregateTerms(
            s,
            p,
            weights,
            view,
            availableManaUnitsFor(s, p).base
        );
        return t.manaDevelopment + t.colorCoverage;
    };
    let net = 0;
    state.players.forEach((before, i) => {
        const own = before.id === casterId;
        const view = own ? seat : otherSeat(seat);
        const loss =
            aggregate(state, before, view) -
            aggregate(after, after.players[i], view);
        net += own ? -loss : loss;
    });
    return net;
}

/** The weighted contributions of one player's resources, from their own
 *  perspective. `sumTerms` of this equals the legacy `playerScore`. */
/** The phases of its active player's turn in which the mana they hold now
 *  can still cast a sorcery-speed card: a main phase is still ahead or under
 *  way (CR 305.1, 505.1). */
function deploysThisTurn(state: GameState, player: PlayerState): boolean {
    return (
        state.activePlayerId === player.id &&
        LAND_PLAY_PHASES_AHEAD.has(state.phase)
    );
}

/** The mana base `player` deploys their hand from (`ai/deploymentDelay.ts`):
 *  the turn under way when it is theirs (what they can spend now, the land
 *  drop still open), else their next turn (the whole base after its untap,
 *  CR 502.3, and its draw, CR 504.1). */
function deploymentBaseFor(
    state: GameState,
    player: PlayerState,
    census: ManaCensus
): DeploymentBase {
    const now = deploysThisTurn(state, player);
    let landsInHand = 0;
    const hand = player.hand;
    for (let i = 0; i < hand.length; i++) if (isLand(hand[i])) landsInHand++;
    // A land counts as one mana a turn even when the census reads it as no
    // source (a fetch land not yet cracked, a filter land with nothing to
    // filter): otherwise playing it would read as slowing the hand down.
    let lands = 0;
    let untappedLands = 0;
    const battlefield = player.battlefield;
    for (let i = 0; i < battlefield.length; i++) {
        if (!isLand(battlefield[i])) continue;
        lands++;
        if (!battlefield[i].isTapped) untappedLands++;
    }
    const perTurnMana = Math.max(census.base.length, lands);
    const library = Array.isArray(player.library) ? player.library : [];
    let libraryLands = 0;
    for (let i = 0; i < library.length; i++) {
        if (isLand(library[i])) libraryLands++;
    }
    return {
        firstWindowMana: now
            ? Math.max(census.now.length, untappedLands)
            : perTurnMana,
        perTurnMana,
        landsInHand,
        libraryLandShare:
            library.length > 0 ? libraryLands / library.length : 0,
        // CR 305.2 — one land drop per turn; the turn under way keeps the
        // drops it has not spent.
        firstWindowLandDrops: now
            ? Math.max(
                  0,
                  LAND_DROPS_PER_TURN - (player.landsPlayedThisTurn ?? 0)
              )
            : LAND_DROPS_PER_TURN,
        firstWindowDraws: now ? 0 : 1,
    };
}

/** The hand term: the latent worth of every card `player` holds, each
 *  sorcery-speed one discounted by the turns its owner's mana base needs to
 *  cast it alone and the turns it queues behind the rest of the hand for that
 *  base (`ai/deploymentDelay.ts`; a card with instant speed is held by choice
 *  and stays out of the schedule).
 *
 *  Latent worth (ADR 0018): each card's `cardValue`, valued against THIS
 *  board — a targeted, board-affecting Op in its script prices at the
 *  realised loss of its best legal victim, not at a fixed representative
 *  permanent (issue #3398).
 *
 *  An exiled card this player may still PLAY is latent material exactly like
 *  a hand card (CR 716.3d: an Adventure resolves into exile and "for as long
 *  as that card remains exiled, that player may play it"; the impulse and
 *  madness windows ride the same grant). It keeps its whole worth: the cost
 *  an exile cast pays is often not its mana cost, so it is not scheduled.
 *  So is a card exiled with a permanent this player controls whose own live
 *  ability puts it onto the battlefield under this player's control (CR
 *  607.2a, `ai/linkedExileReach.ts`): the permanent is the permission, and
 *  no mana casts it, so it takes no delay.
 *
 *  A card in this player's graveyard whose own ability returns it to their
 *  hand at the beginning of their upkeep, for free and unconditionally
 *  (CR 503.1a / 603.2b, `returnsToHandAtOwnUpkeep`), is a hand card that
 *  arrives late: held, and scheduled like one. The wait is real only once
 *  the owner's own upkeep has passed this turn — then it takes one
 *  `deploymentLoneDecay` turn on top of its schedule; otherwise it is in hand
 *  before the owner's next main phase, as the card held now would be usable.
 *
 *  A land is played, never cast (CR 305.1): it takes no delay and feeds the
 *  schedule's land drops instead. */
function heldCardsWorth(
    state: GameState,
    player: PlayerState,
    weights: EvalWeights,
    seat: SeatView,
    pass: Layer7Pass,
    memo: ManaCensusMemo
): number {
    const playable = playableExileCards(state, player);
    const returning = upkeepReturners(player);
    const held = [
        ...player.hand,
        ...new Set(playable.concat(retrievableLinkedExile(state, player))),
        ...returning,
    ];
    // A returner reaches the hand at its owner's next upkeep: before that
    // player's next main phase while this is not their turn (or their upkeep
    // has not passed yet), one turn late once it has.
    const returnShare =
        returning.length > 0 && returnsLate(state, player)
            ? weights.deploymentLoneDecay
            : 1;
    const worths: number[] = [];
    const cast: number[] = [];
    const castCosts: number[] = [];
    const castWorths: number[] = [];
    // Only a HAND card is cast for its own mana cost here: an exiled card may
    // be cast without paying it (suspend, plot, cipher) or for another cost
    // (foretell), so it neither queues nor takes the hand's mana.
    // A returner is cast from the hand it returns to, for its mana cost, so
    // it queues like a hand card.
    const castable = new Set<CardInstanceState>(player.hand.concat(returning));
    const late = new Set<CardInstanceState>(returnShare < 1 ? returning : []);
    let total = 0;
    for (let i = 0; i < held.length; i++) {
        const c = held[i];
        const worth =
            cardValue(
                state,
                c,
                latentBoardFor(state, player, c, weights, seat, pass),
                weights.latent,
                pass,
                weights.latentCreatureDiscount,
                weights.latentFlashCreatureDiscount,
                weights
            ) * (late.has(c) ? returnShare : 1);
        worths.push(worth);
        total += worth;
        if (
            (weights.deploymentDelayDecay < 1 ||
                weights.deploymentLoneDecay < 1) &&
            castable.has(c) &&
            !isLand(c) &&
            !hasInstantSpeed(c)
        ) {
            cast.push(i);
            // CR 601.2f — the total cost after every increase and reduction.
            castCosts.push(
                castCostTotal(getInstanceManaCost(c), {
                    state,
                    caster: player,
                    card: c,
                })
            );
            castWorths.push(worth);
        }
    }
    if (cast.length === 0) return total;
    const waits = deploymentWaits(
        castCosts,
        castWorths,
        deploymentBaseFor(
            state,
            player,
            availableManaUnitsFor(state, player, memo)
        )
    );
    for (let k = 0; k < cast.length; k++) {
        // Issue #11473 — the turns the card needs on its own (its cost read
        // as a delay) and the turns it queues behind the hand, each with its
        // own decay.
        const share =
            deploymentShare(waits.lone[k], weights.deploymentLoneDecay) *
            deploymentShare(waits.queue[k], weights.deploymentDelayDecay);
        if (share === 1) continue;
        total -= worths[cast[k]] * (1 - share);
    }
    return total;
}

/** The cards in `player`'s graveyard their own upkeep trigger returns to
 *  `player`'s hand (`returnsToHandAtOwnUpkeep`). A card owned by another
 *  player returns to ITS owner's hand, never this one. */
function upkeepReturners(player: PlayerState): CardInstanceState[] {
    const out: CardInstanceState[] = [];
    const cardList = player.graveyard;
    for (let i = 0; i < cardList.length; i++) {
        const c = cardList[i];
        if (c.ownerId === player.id && returnsToHandAtOwnUpkeep(c)) out.push(c);
    }
    return out;
}

/** CR 503.1a — whether `player`'s next upkeep return comes a turn later than
 *  their next main phase: it is their turn and their upkeep is behind them. */
function returnsLate(state: GameState, player: PlayerState): boolean {
    if (state.activePlayerId !== player.id) return false;
    return (
        state.phase !== "MULLIGAN" &&
        state.phase !== "UNTAP" &&
        state.phase !== "UPKEEP"
    );
}

/** Issue #11094 — CR 603.7a / 121.1: the cards the delayed triggers queued
 *  on `state` will draw for `player` (`pendingDrawCount`), credited to the
 *  hand they will land in, each at its library's mean latent worth — the
 *  order is hidden, the contents are not. Without it a cantrip whose draw is
 *  delayed ("draw a card at the beginning of the next turn's upkeep") reads
 *  at every leaf before that upkeep as a card thrown away. At most the
 *  library's size is drawn; a library holding a hidden placeholder is
 *  unreadable and credits nothing. Exactly zero with no such trigger queued. */
function pendingDrawsWorth(
    state: GameState,
    player: PlayerState,
    weights: EvalWeights,
    pass: Layer7Pass
): number {
    const count = pendingDrawCount(state, player.id);
    if (count === 0) return 0;
    const library = player.library;
    const drawn = Math.min(count, library.length);
    if (drawn === 0) return 0;
    let total = 0;
    for (let i = 0; i < library.length; i++) {
        const c = library[i];
        if (String(c.card.id ?? "") === PLACEHOLDER_CARD_ID) return 0;
        total += cardValue(
            state,
            c,
            undefined,
            weights.latent,
            pass,
            weights.latentCreatureDiscount,
            weights.latentFlashCreatureDiscount,
            weights
        );
    }
    return drawn * (total / library.length);
}

function playerTerms(
    state: GameState,
    player: PlayerState,
    weights: EvalWeights,
    seat: SeatView,
    pass: Layer7Pass,
    memo: ManaCensusMemo,
    generated: number
): EvalTerms {
    const terms: EvalTerms = {
        finiteManaUses: 0,
        life: player.life * weights.lifeWeight,
        // Latent worth of the hand (ADR 0018), each card discounted by the
        // turns its owner's mana base needs to cast it (`heldCardsWorth`).
        hand:
            heldCardsWorth(state, player, weights, seat, pass, memo) +
            pendingDrawsWorth(state, player, weights, pass),
        creatures: 0,
        permanents: 0,
        mana: 0,
        manaDevelopment: 0,
        colorCoverage: 0,
        flexibility: 0,
        combatReserve: 0,
        landTempo: 0,
        library: libraryTerm(state, player, weights),
        poison: poisonTerm(player.poisonCounters ?? 0, weights),
        energy: energyTerm(player, weights),
        graveyard: graveyardEngineTerm(player, weights),
        graveyardReach: graveyardReachTerm(state, player, weights),
        manaSet:
            weights.manaSetWeight *
            boardConditionalManaShortfall(player, weights.manaSetDecay),
        generated,
    };

    // The face-down creatures read below, with their realized bodies: their
    // turn-up floor (`faceDownTurnUpFloor`) needs the mana base census.
    const faceDownBodies: [CardInstanceState, number][] = [];
    const permList = player.battlefield;
    for (let i = 0; i < permList.length; i++) {
        const perm = permList[i];
        terms.permanents += weights.permanentWeight;
        // Issue #5154 — a restriction source's standing worth (see
        // `permanentRealisedValue`, which reads the same function). Under
        // `permanents` for a creature source too (Akron Legionnaire): its
        // body stays in `creatures`, what it does to the rest of the board
        // is a presence fact, not a body one.
        terms.permanents += restrictionSourceWorth(state, perm, weights, pass);
        // Issue #5362 — a standing replacement's worth to its controller
        // (`replacementStandingWorth`), read once here and by the lens.
        terms.permanents += replacementStandingWorth(
            state,
            perm,
            weights,
            pass
        );
        // Issue #5363 — a standing spell cost modifier's mana economy
        // (`costModifierStandingWorth`), read once here and by the lens.
        terms.permanents += costModifierStandingWorth(state, perm, weights);
        if (fightsAsCreatureBody(state, perm)) {
            const body = boardCreatureWorth(state, perm, weights, pass);
            terms.creatures += body;
            if (perm.faceDown === true) faceDownBodies.push([perm, body]);
        } else {
            // Non-creature, non-land beneficial permanents (a static buff
            // Enchantment like Castle, a card-advantage Artifact like Jayemdae
            // Tome) carry no power/toughness, so without a realized body value
            // they registered only the flat W_PERMANENT (5) — destroying one
            // read as ~neutral and the bot would Disenchant its OWN Castle
            // (issue #365). Give them the SAME Forge-scale realized worth their
            // `cardValue` body assigns latently (an `aiValue` override or
            // `NONCREATURE_BASE + MV × W_NC_MV`), so their loss is a measurable,
            // correctly-signed material change in both `materialMargin` and
            // `evaluate`. A land takes no body here — its worth is already
            // counted by the `mana` term (an untapped source), so adding the
            // body would double-count and skew the land-drop invariant (issue
            // #149) — only the standing worth of its NON-mana abilities (issue
            // #5155, `landStandingAbilityValue`), which that term cannot see.
            //
            // CR 306.5b / 606.4 (issue #2491, ADR 0107) — a PLANESWALKER's
            // realized worth is that same body scaled by how much of its
            // useful loyalty range it currently holds. Loyalty counters are a
            // resource: a `-N` that empties the walker trades the permanent
            // away, and a `+1` banks a real gain. Without the scale both
            // valued as ~nothing and the search picked between them by
            // rollout noise. `loyaltyRealizationRatio` is exactly 1 at
            // starting loyalty (and for every non-walker), so this line is a
            // no-op for the rest of the catalogue and for every position that
            // existed before the term. The flat `W_PERMANENT` above stays
            // unscaled — "a permanent is here" is equally true at 1 loyalty.
            if (!isLand(perm)) {
                terms.permanents += nonCreatureBodyValue(
                    state,
                    revertedShape(perm),
                    weights,
                    pass
                );
            } else {
                terms.permanents += landStandingAbilityValue(
                    state,
                    perm,
                    weights,
                    pass
                );
            }
        }
    }
    // Issue #4758 — the realized side's counterpart of an ETB Ability in
    // flight (see `etbAbilitiesInFlight`).
    terms.creatures += etbAbilitiesInFlight(state, player, weights, pass);
    // Issue #6334 — the permanents a scheduled delayed trigger returns from
    // exile to this player (see `pendingReturnsWorth`).
    const returning = pendingReturnsWorth(state, player, weights, seat, pass);
    terms.creatures += returning.creatures;
    terms.permanents += returning.permanents;
    // Issue #9728 — the cards an exile-waiting payoff returns to this player
    // (see `exileWaitingReturnsWorth`).
    const waiting = exileWaitingReturnsWorth(state, player, weights, pass);
    terms.creatures += waiting.creatures;
    terms.permanents += waiting.permanents;
    const manaCensus = availableManaUnitsFor(state, player, memo);
    for (let i = 0; i < faceDownBodies.length; i++) {
        const [perm, body] = faceDownBodies[i];
        const floor = faceDownTurnUpFloor(
            perm,
            player,
            manaCensus.base,
            weights,
            seat
        );
        if (floor > body) terms.creatures += floor - body;
    }
    // MATERIAL: how many sources are owned, not how many are untapped right
    // now (issue #3377 — see `manaSourceTermFor`). Tapping a source to pay for
    // something forfeits nothing durable; it untaps next turn (CR 502.3), and
    // the option it gave up THIS turn is `flexibility`'s job, priced below off
    // `manaCensus.now`.
    terms.mana = manaSourceTermFor(state, player, weights, pass);
    // Issue #7791 — the board the pending returns restore: the mana sources
    // and the curve they give back are read where the material aggregates
    // read the battlefield (see `stateWithPendingReturns`).
    const restored = restoredSeat(state, player);
    if (restored) {
        terms.mana += returningManaSourcesTerm(
            restored.player,
            new Set(
                restored.player.battlefield
                    .filter((c) => !player.battlefield.includes(c))
                    .map((c) => c.id)
            ),
            weights
        );
    }
    // CR 118.3 / 122.1 (issue #3530) — what the two-valued `mana` read above
    // cannot see: how many activations a counter-paid source has left. Zero on
    // a board of renewable sources.
    terms.finiteManaUses = finiteManaUsesTermFor(player, weights);
    const aggregates = restored
        ? baseAggregateTerms(
              restored.state,
              restored.player,
              weights,
              seat,
              availableManaUnitsFor(restored.state, restored.player).base
          )
        : baseAggregateTerms(state, player, weights, seat, manaCensus.base);
    terms.manaDevelopment = aggregates.manaDevelopment;
    terms.colorCoverage = aggregates.colorCoverage;
    // Reactive flexibility uses the SAME available-mana count as the affordability
    // gate, so it can only reward instants the player can actually cast now — and
    // activated options the player can actually pay for (issue #1890 item 3).
    terms.flexibility = flexibilityTerm(state, player, manaCensus.now, weights);
    terms.combatReserve = combatReserveTerm(state, player, manaCensus, weights);
    terms.landTempo = landTempoTerm(state, player, manaCensus, weights);
    return terms;
}

function sumTerms(t: EvalTerms): number {
    return (
        t.life +
        t.hand +
        t.creatures +
        t.permanents +
        t.mana +
        t.finiteManaUses +
        t.manaDevelopment +
        t.colorCoverage +
        t.flexibility +
        t.combatReserve +
        t.landTempo +
        t.library +
        t.poison +
        t.energy +
        t.graveyard +
        t.graveyardReach +
        t.manaSet +
        t.generated
    );
}

/** The generated vector's correction to one evaluation (ADR 0186, Decision 1;
 *  issue #10862): what the weight table in `weights` prices on `state`, read
 *  for the seat the evaluation is asked for, split by the side each column
 *  counts for. Each half is that side's `generated` term.
 *
 *  With no table — the committed vector, and so the Bot players face — the
 *  generated vector is not read and both halves are zero: one property read
 *  per evaluation. A table arrives only through a search variant
 *  (`SearchVariant.evalWeights`). */
function generatedCorrectionFor(
    state: GameState,
    playerId: string,
    weights: EvalWeights,
    memo: ManaCensusMemo
): GeneratedCorrection {
    const table = weights.generatedWeights;
    return table
        ? generatedCorrection(state, playerId, table, memo)
        : NO_GENERATED_CORRECTION;
}

const NO_GENERATED_CORRECTION: GeneratedCorrection = Object.freeze({
    self: 0,
    opp: 0,
});

/** Material score of one player's resources, from their own perspective. */
function playerScore(
    state: GameState,
    player: PlayerState,
    weights: EvalWeights,
    seat: SeatView,
    pass: Layer7Pass,
    memo: ManaCensusMemo,
    generated: number
): number {
    return sumTerms(
        playerTerms(state, player, weights, seat, pass, memo, generated)
    );
}

/** Score `state` from `playerId`'s perspective. Higher = better for the player.
 *  Terminal positions dominate: a win returns ≥ +WIN_SCORE, a loss ≤ −WIN_SCORE
 *  (offset by the surviving material margin so winning lines stay comparable).
 *
 *  `weights` (issue #2683) defaults to `DEFAULT_EVAL_WEIGHTS` — today's
 *  production constants, byte-for-byte — so every existing call site (the
 *  search, greedy selection, the self-play ladder, tests) is unaffected by
 *  this parameter's addition unless it explicitly passes a different vector.
 *
 *  `memo` (issue #4461): a caller that reads more of `state` around the
 *  evaluation (the policy's combat corrections) hands its own, so the seats'
 *  censuses are walked once between them. */
export function evaluate(
    state: GameState,
    playerId: string,
    weights: EvalWeights = DEFAULT_EVAL_WEIGHTS,
    memo?: ManaCensusMemo
): number {
    return evaluateWithMargin(state, playerId, weights, memo).value;
}

/** `evaluate` and `materialMargin` from ONE scoring of both players (issue
 *  #4459): `value` is exactly `evaluate(state, playerId, weights)` and `margin`
 *  exactly `materialMargin(state, playerId, weights)` — the margin is the
 *  pre-terminal material difference `evaluate` already computes on its way to
 *  the value. The search scores every leaf this way instead of paying the two
 *  player scores twice. */
export function evaluateWithMargin(
    state: GameState,
    playerId: string,
    weights: EvalWeights = DEFAULT_EVAL_WEIGHTS,
    memo: ManaCensusMemo = newManaCensusMemo()
): { value: number; margin: number } {
    const me = state.players.find((p) => p.id === playerId);
    const opp = state.players.find((p) => p.id !== playerId);
    if (!me || !opp) return { value: 0, margin: 0 };

    // ONE layer-7 pass for the whole leaf (issue #4462). An evaluation only
    // reads `state`, so every creature it prices — both seats' boards, the
    // hands, the race and the combat terms — is read against one fixed board
    // and shares one walk of its P/T sources. Likewise ONE mana census per
    // seat (issue #4461): the material terms take it first, the combat terms'
    // castable-interaction reads find it in `memo`.
    const pass = beginLayer7Pass(state);
    const generated = generatedCorrectionFor(state, playerId, weights, memo);
    const margin =
        playerScore(state, me, weights, "own", pass, memo, generated.self) -
        playerScore(state, opp, weights, "observed", pass, memo, generated.opp);
    return {
        value: valueFromMargin(state, me, opp, margin, weights, pass, memo),
        margin,
    };
}

/** The rest of `evaluate` once the material margin is known: the terminal
 *  offset, or the open-position race and combat terms. */
function valueFromMargin(
    state: GameState,
    me: PlayerState,
    opp: PlayerState,
    margin: number,
    weights: EvalWeights,
    pass: Layer7Pass,
    memo: ManaCensusMemo
): number {
    const playerId = me.id;

    // Terminal detection. A recorded game-over is authoritative; otherwise a
    // player at ≤ 0 life has effectively lost (SBA may not have run on this
    // sandbox state yet). The material margin is added so two won/lost lines
    // remain ordered by how decisive they are. The Danger Clock is omitted in
    // terminal positions — the outcome already dominates and the race is moot.
    if (state.gameOver) {
        // CR 104.4a — a drawn game is a neutral terminal: neither a win nor a
        // loss for either player (Divine Intervention).
        if (state.gameOver.isDraw) return 0;
        if (state.gameOver.winnerId === playerId)
            return weights.winScore + margin;
        if (state.gameOver.loserId === playerId)
            return -weights.winScore + margin;
    }
    // CR 704.5c — ten poison counters is the same loss, read the same way.
    const oppLost = hasLostByLifeOrPoison(state, opp);
    const meLost = hasLostByLifeOrPoison(state, me);
    if (oppLost && !meLost) return weights.winScore + margin;
    if (meLost && !oppLost) return -weights.winScore + margin;
    // CR 603.7a / 104.3e (issue #10818) — a delayed "pay or lose the game"
    // obligation its payer cannot meet is the same loss, one trigger before
    // the engine records it (`holdsUnpayableLossObligation`). Read here, in
    // the shared leaf, so the rollout policy's one-ply probe (which resolves
    // the cast that queues it) and a leaf cut before the upkeep both see it.
    // Exactly zero with no delayed trigger queued and none fired onto the
    // stack.
    const oppBound = holdsUnpayableLossObligation(state, opp.id);
    const meBound = holdsUnpayableLossObligation(state, me.id);
    if (oppBound && !meBound) return weights.winScore + margin;
    if (meBound && !oppBound) return -weights.winScore + margin;

    // Open position: add the Danger Clock race term (ADR 0018) and, on a
    // declare-attackers leaf, the expected combat exchange (ADR 0020 §3). Both
    // are kept OUT of `materialMargin` so the issue-#138 saturation-proof
    // tie-break stays pure material; they shape only the leaf `evaluate` the
    // reward band reads.
    // Issue #7791 — the race is read past this turn, on the board the
    // pending returns restore: a creature in temporary exile is back before
    // either seat's next combat (this turn's missing blocker is priced in
    // `pendingReturnsWorth`).
    const restored = stateWithPendingReturns(state);
    return (
        margin +
        (restored
            ? dangerClock(restored, playerId)
            : dangerClock(state, playerId, pass)) +
        declaredCombatDelta(state, me.id, weights, pass, memo) +
        lethalUnblockedDelta(state, playerId, weights, pass, memo) +
        deckOutDelta(state, me, opp, weights) +
        pendingLoyaltyActivationsDelta(state, me, weights) -
        pendingLoyaltyActivationsDelta(state, opp, weights)
    );
}

/** CR 606.3 — the loyalty activations `player`'s planeswalkers still hold
 *  this turn (`pendingLoyaltyActivationWorth`, summed). Kept OUT of the
 *  material margin with the race and combat terms: an activation not yet
 *  taken is an option of this turn, not material on the board, so the
 *  material tie-break still reads a walker at what it holds. */
function pendingLoyaltyActivationsDelta(
    state: GameState,
    player: PlayerState,
    weights: EvalWeights
): number {
    let sum = 0;
    const list = player.battlefield;
    for (let i = 0; i < list.length; i++) {
        sum += pendingLoyaltyActivationWorth(state, list[i], weights);
    }
    return sum;
}

/** Whether `playerId` has lost the game in `state` and the opponent has not:
 *  `valueFromMargin`'s terminal reading, without its scale. A recorded
 *  `gameOver` is authoritative (a draw is no loss, CR 104.4a); otherwise
 *  CR 704.5a / 704.5c on the players, since the state-based actions may not
 *  have run on a sandbox state yet. */
export function hasLostGame(state: GameState, playerId: string): boolean {
    if (state.gameOver) {
        return !state.gameOver.isDraw && state.gameOver.loserId === playerId;
    }
    const me = state.players.find((p) => p.id === playerId);
    const opp = state.players.find((p) => p.id !== playerId);
    if (!me || !opp) return false;
    return (
        hasLostByLifeOrPoison(state, me) && !hasLostByLifeOrPoison(state, opp)
    );
}

/** CR 704.5a / 704.5c — a player at 0 or less life, or with ten or more
 *  poison counters, has lost; the SBA may not have run on a sandbox state. An
 *  effect that keeps the player in the game is asked as the SBA asks it
 *  (CR 614.1), and only of a player who meets a condition. */
function hasLostByLifeOrPoison(state: GameState, player: PlayerState): boolean {
    return (
        (player.life <= 0 && lossApplies(state, player.id, "life-zero")) ||
        ((player.poisonCounters ?? 0) >= POISON_LOSS_COUNTERS &&
            lossApplies(state, player.id, "poison"))
    );
}

/** CR 104.3c / 704.5b — an empty library IS a loss, one step before the SBA
 *  records it.
 *
 *  The same shape and the same justification as `lethalUnblockedDelta` below:
 *  losing to an empty library happens at the next DRAW, not at the moment the
 *  last card leaves, so `state.gameOver` and `hasDrawnFromEmpty` are both still
 *  false on the leaf where the kill is decided. The graded `libraryTerm` gives
 *  the search a gradient to climb toward that leaf; this puts the leaf itself
 *  in the terminal band, where the surviving material margin still orders two
 *  winning lines (issue #138).
 *
 *  NARROW SUPPORT: exactly zero unless a library is actually empty, so no
 *  position that is not one draw from a deck-out can be moved by it.
 *
 *  Both libraries empty is NOT resolved here — see the note in the body. */
function deckOutDelta(
    state: GameState,
    me: PlayerState,
    opp: PlayerState,
    weights: EvalWeights
): number {
    const meEmpty = me.library.length === 0;
    const oppEmpty = opp.library.length === 0;
    if (!meEmpty && !oppEmpty) return 0;
    // CR 614.1a (issue #3231) — an empty library whose next draw is replaced
    // by its owner's win (Jace, Wielder of Mysteries) is one draw from a WIN,
    // not a deck-out: the same terminal band, with the sign flipped. Read only
    // on an empty library, so no other position pays for the scan.
    const meWins = meEmpty && drawFromEmptyLibraryWins(state, me.id);
    const oppWins = oppEmpty && drawFromEmptyLibraryWins(state, opp.id);
    if (meWins !== oppWins)
        return meWins ? weights.winScore : -weights.winScore;
    if (meWins && oppWins) return 0;
    // EXACTLY ONE empty library, and no verdict at all otherwise.
    //
    // Both-empty is deliberately NOT resolved here, though it is the endgame a
    // mill deck produces and though whose draw comes next really does decide it
    // (CR 504.1). A terminal verdict for it was tried and withdrawn, for two
    // measured reasons: every hand-built fixture in the suite has `library: []`
    // for both seats (`cards/__tests__/setup.helper.ts`), so it fired on essentially
    // every synthetic board; and terminal bands STACK — a position already lost
    // to `lethalUnblockedDelta` scored −2 × winScore, the exact doubling that
    // term's own history records fighting once already.
    //
    // Both-empty is instead resolved, sub-terminally, by `libraryTerm`'s
    // half-draw handicap: the player about to draw is strictly worse off, so
    // the position is never read as neutral, and the won-band ORDERING below
    // makes every step towards it strictly worse anyway.
    if (meEmpty === oppEmpty) return 0;
    return oppEmpty ? weights.winScore : -weights.winScore;
}

// --- Lethal-on-the-table term (issue #1489, ADR 0070 §5) -------------------
//
// MEASURED, not assumed. At a `declare-blockers` leaf the pre-existing
// evaluation is BYTE-IDENTICAL for "chump-block and live" and "take it and
// die":
//
//   * `declaredCombatDelta` is zero by construction once blockers are
//     confirmed (it scores a combat *pending* blocks);
//   * `dangerClock` is the STEADY-STATE race term — it never reads
//     `state.combat`, so a declared attack and a declared block move it not at
//     all;
//   * the material terms are the PRE-damage snapshot: nothing has died and no
//     life has been lost yet.
//
// So the leaf carried NO signal at all for the one decision that decides the
// game, and the choice fell entirely to whether a rollout happened to reach
// the damage step — noise, and demonstrably non-monotonic in the budget (the
// charter position blocks on 5/5 seeds at 100 iterations and DECLINES on 3/5
// at the production 400).
//
// The fix is a term with NARROW SUPPORT (ADR 0070 §5), not a re-weight: it is
// EXACTLY ZERO unless a confirmed block leaves combat damage lethal to the
// defending player, so it cannot degrade any position that does not exhibit
// the pattern. No global weight (`W_LIFE`, `W_CLOCK`, `BLOCK_CAUTION_FRACTION`)
// is touched.
//
// Its MAGNITUDE is terminal-scale on purpose, and that too is measured rather
// than picked: the open reward band saturates at `MATERIAL_FULL = 500`
// (`search.ts`), and the charter position already sits at ≈ −1000, so ANY
// sub-terminal penalty — 500, 5 000, 20 000 — maps to the identical saturated
// reward and would be invisible. A term that cannot move the reward is not a
// fix. `WIN_SCORE` puts the leaf in the LOST band, where the surviving
// material margin still discriminates (issue #138), which is exactly the
// semantics the position deserves: unblocked lethal damage with blockers
// already locked in IS a loss (CR 510.1c/704.5a), one step before the SBA
// records it.
//
// Deliberately CONSERVATIVE (it under-reports rather than over-fires):
//   * a blocked attacker contributes nothing unless it has trample, and then
//     only its overflow past lethal to each live blocker (CR 702.19b, issue
//     #5785 — `playerDamageOf`, shared with `declaredBlockDelta`);
//   * an attacker directed at a planeswalker (CR 508.1a) never touches the
//     player's life, so it is excluded;
//   * it fires only once blockers are CONFIRMED — at declare-attackers time
//     the defender has not yet had its say, and the term stays zero;
//   * its support is the DECLARE_BLOCKERS phase and nothing else: `state.combat`
//     survives the damage steps, so without a phase guard the term would
//     re-count damage already dealt against the already-reduced life;
//   * every engine-modelled way the damage can fail to arrive zeroes it —
//     `preventAllCombatDamageThisTurn` (Fog), `sourcePreventionShields`
//     (CR 510.1c / 615), `combatDamageImmunity` (Ebony Horse), an unspent
//     `playerDamagePrevention` shield (CR 615.1) — and `blockedAttackerIds`
//     (CR 509.1h) is consulted, not just the live block graph.
//
// WIRED AT EXACTLY TWO SEAMS, each counting it ONCE: `evaluate` (the shared
// leaf the reward band reads) and `blockDeltaOf` (search.ts — the root
// block-quality tie-break lens). It is deliberately NOT inside
// `declaredBlockDelta` itself, because `policyValue` (search.ts) sums
// `evaluate` AND `declaredBlockDelta`: folding it into the latter would make
// the rollout default policy see ±2·WIN_SCORE.

/** What `damageByWalker` costs the defender, in the board term's own units:
 *  combat damage removes that many loyalty counters (CR 120.3c), so a walker
 *  left above zero loses the realized worth its lower loyalty no longer
 *  carries (`nonCreatureBodyValue`, scaled by `loyaltyRealizationRatio`), and
 *  one taken to zero is put into the graveyard (CR 704.5i) — its whole
 *  `permanentRealisedValue`. An id no longer on `defender`'s battlefield costs
 *  nothing: its attacker deals no combat damage (CR 510.1b). Never life — the
 *  two resources are priced apart. */
function walkerDamagePrice(
    state: GameState,
    defender: PlayerState,
    damageByWalker: Record<string, number>,
    weights: EvalWeights,
    pass: Layer7Pass
): number {
    let price = 0;
    const entries2 = Object.entries(damageByWalker);
    for (let i = 0; i < entries2.length; i++) {
        const [walkerId, damage] = entries2[i];
        if (damage <= 0) continue;
        const walker = defender.battlefield.find((c) => c.id === walkerId);
        if (!walker || !isPlaneswalker(walker)) continue;
        const loyalty = currentLoyalty(walker);
        if (damage >= loyalty) {
            price += permanentRealisedValue(state, walker, weights, pass);
            continue;
        }
        // A creature-planeswalker's body is `evaluateCreature`'s, which no
        // loyalty scales; its marked damage (CR 120.3e) is not modelled here.
        if (isCreature(walker)) continue;
        const damaged: CardInstanceState = {
            ...walker,
            counters: {
                ...walker.counters,
                [LOYALTY_COUNTER_KEY]: loyalty - damage,
            },
        };
        price +=
            nonCreatureBodyValue(state, walker, weights, pass) -
            nonCreatureBodyValue(state, damaged, weights, pass);
    }
    return price;
}

/** Invert `blockerAssignments` (blocker → attackers) into attacker → blockers,
 *  in stable listed order, so each attacker's combat can be resolved
 *  independently. Shared by `declaredBlockDelta` and `declaredFaceDamage` so
 *  the two can never disagree about who is blocked. */
function blockersByAttacker(
    combat: NonNullable<GameState["combat"]>,
    defender: PlayerState
): Map<string, CardInstanceState[]> {
    const out = new Map<string, CardInstanceState[]>();
    const entries2 = Object.entries(combat.blockerAssignments);
    for (let i = 0; i < entries2.length; i++) {
        const [blockerId, atkIds] = entries2[i];
        const blocker = defender.battlefield.find((c) => c.id === blockerId);
        if (!blocker) continue;
        const atkIdList = atkIds;
        for (let j = 0; j < atkIdList.length; j++) {
            const atkId = atkIdList[j];
            const list = out.get(atkId) ?? [];
            list.push(blocker);
            out.set(atkId, list);
        }
    }
    return out;
}

/** The declared attackers whose damage is already locked in before blocks:
 *  those no permanent of the defending (non-active) player can block.
 *
 *  CR 509.1a — only untapped creatures can be chosen to block, so without one
 *  a declared attack goes unblocked whole. CR 509.1b — a creature that can
 *  block at all still cannot block an attacker whose restrictions it would
 *  disobey (an evasion ability, "can't be blocked this turn"), so such an
 *  attacker goes unblocked whatever the defender declares (issue #12000):
 *  read per attacker off `validateBlockerEligibility`, the engine's own
 *  check, against every untapped creature the defender controls.
 *
 *  `null` keeps the window shut: an untapped permanent with an activation
 *  that animates ITSELF (a manland; a Vehicle's crew, CR 702.122a) can become
 *  a creature before blocks, and which attackers it could then block is not
 *  read here. The window under-reports, never over-fires. */
function preBlockUnblockableAttackerIds(
    state: GameState,
    attackerIds: readonly string[],
    attacker: PlayerState,
    defender: PlayerState
): Set<string> | null {
    const blockers: CardInstanceState[] = [];
    const bf = defender.battlefield;
    for (let i = 0; i < bf.length; i++) {
        const c = bf[i];
        if (c.isTapped) continue;
        if (isCreature(c)) {
            blockers.push(c);
            continue;
        }
        if (
            getEffectiveActivatedAbilities(c).some(
                ({ ability }) =>
                    ability.animatesSelf === true ||
                    selfAnimateOp(ability) !== undefined
            )
        ) {
            return null;
        }
    }
    const out = new Set<string>();
    for (let i = 0; i < attackerIds.length; i++) {
        const atk = attacker.battlefield.find((c) => c.id === attackerIds[i]);
        if (!atk) continue;
        if (
            !blockers.some(
                (b) => validateBlockerEligibility(atk, b, bf, state).eligible
            )
        ) {
            out.add(atk.id);
        }
    }
    return out;
}

/** The combat damage a CONFIRMED block leaves headed at the defending PLAYER,
 *  plus who that player is: `damage` reaches their life, `poison` is the part
 *  dealt by infect sources, which reaches their poison counters instead
 *  (CR 702.90b). `null` when no block is confirmed — the one shape both
 *  consumers below need, so "which attacker is unblocked" is computed in
 *  exactly one place. Pure. */
function declaredFaceDamage(
    state: GameState,
    pass: Layer7Pass
): {
    defender: PlayerState;
    attacker: PlayerState;
    damage: number;
    poison: number;
} | null {
    // PHASE GUARD (mandatory). `state.combat` — `confirmed`, `blockersConfirmed`
    // and `attackerIds` included — SURVIVES the damage steps: it is torn down
    // only as END_OF_COMBAT *ends* (`endCombatStep`, phases.ts, CR 511.3).
    // Without this guard the term would re-count damage ALREADY APPLIED against
    // the ALREADY-REDUCED life at every COMBAT_DAMAGE / END_OF_COMBAT leaf,
    // firing on any attack that took the defender past roughly half its life —
    // a broad, common-position false `∓WIN_SCORE`. DECLARE_BLOCKERS is the only
    // PRE-damage phase in which `blockersConfirmed` can be true, so it is the
    // term's entire support window (CR 509 → 510).
    //
    // Issue #10492 — a second, PRE-block window: a declared attacker the
    // defender cannot block (`preBlockUnblockableAttackerIds`: no untapped
    // creature, CR 509.1a, or none that may block it, CR 509.1b — issue
    // #12000) deals locked-in damage, the same as past a confirmed empty
    // block, one declaration early. It opens in DECLARE_ATTACKERS and in
    // DECLARE_BLOCKERS before the defender confirms, and counts only those
    // attackers. A permanent that can animate itself keeps it shut; a
    // creature flashed in before blocks, an evasion granted or lost before
    // blocks, or an effect letting a tapped creature block, is outside this
    // reading; the term recomputes on the state that holds it.
    const combat = state.combat;
    if (!combat || !combat.confirmed || combat.attackerIds.length === 0) {
        return null;
    }
    const confirmedBlock =
        state.phase === "DECLARE_BLOCKERS" && combat.blockersConfirmed;
    const preBlock =
        (state.phase === "DECLARE_ATTACKERS" ||
            state.phase === "DECLARE_BLOCKERS") &&
        !combat.blockersConfirmed;
    if (!confirmedBlock && !preBlock) return null;
    // CR 615 / 615.12 — a resolved Fog. `applyAllCombatDamage` returns
    // immediately on this flag UNLESS a source-side unpreventable-combat-damage
    // static is on the board (Questing Beast), in which case its controller's
    // creatures still connect. Mirrors `phases.ts`'s own guard so the bot does
    // not write off a lethal swing the engine will actually apply.
    // CR 615.12 (issue #3303) — the GAME-scoped "damage can't be prevented this
    // turn" lock (Stomp) disables the Fog outright, for every source at once,
    // so the engine runs the whole step and the bot must not write the swing
    // off either.
    if (
        state.preventAllCombatDamageThisTurn &&
        !anyCombatDamageUnpreventableStatic(state) &&
        !isDamageUnpreventableThisTurn(state)
    ) {
        return null;
    }
    const attackerId = state.activePlayerId; // CR 508.1 — active player attacks.
    const attacker = state.players.find((p) => p.id === attackerId);
    const defender = state.players.find((p) => p.id !== attackerId);
    if (!attacker || !defender) return null;
    // Before blocks, only the attackers nothing can block are counted.
    const lockedIn = confirmedBlock
        ? null
        : preBlockUnblockableAttackerIds(
              state,
              combat.attackerIds,
              attacker,
              defender
          );
    if (!confirmedBlock && (lockedIn === null || lockedIn.size === 0)) {
        return null;
    }

    const byAttacker = blockersByAttacker(combat, defender);
    let damage = 0;
    let poison = 0;
    const atkIdList = combat.attackerIds;
    for (let i = 0; i < atkIdList.length; i++) {
        const atkId = atkIdList[i];
        if (lockedIn && !lockedIn.has(atkId)) continue;
        // CR 508.1a — an attacker aimed at a planeswalker never reaches the
        // player's life (issue #1220).
        if (combat.attackTargets?.[atkId] !== undefined) continue;
        const atk = attacker.battlefield.find((c) => c.id === atkId);
        if (!atk) continue;
        // CR 509.1h — "blocked" is combat STATE, not the live blocker count.
        // `blockedAttackerIds` is the engine's authority (written at every
        // blocker confirmation, read by the damage step itself, phases.ts):
        // an attacker that became blocked stays blocked and deals NOTHING to
        // the player even after every blocker has left the battlefield —
        // unless it has trample, in which case only its overflow past lethal
        // to each live blocker reaches the player (`playerDamageOf`).
        const blockers = byAttacker.get(atkId) ?? [];
        const blocked =
            combat.blockedAttackerIds?.includes(atkId) || blockers.length > 0;
        const toPlayer = playerDamageOf(state, atk, blocked, blockers, pass);
        if (toPlayer <= 0) continue;
        // CR 615.12 — this attacker's combat damage can't be prevented
        // (Questing Beast), so every shield below is a no-op against it.
        // Mirrors `applyOneCombatDamage`'s own per-source computation.
        const unpreventable =
            isCombatDamageUnpreventable(state, atk) ||
            isDamageUnpreventableThisTurn(state);
        // CR 615 — the Fog, re-applied PER ATTACKER exactly as the engine does
        // (`applyOneCombatDamage`, phases.ts). The blanket early return above
        // is skipped whenever ANY battlefield carries an unpreventable-combat-
        // damage static — `anyCombatDamageUnpreventableStatic` is board-wide,
        // so the OPPONENT's Questing Beast disables it too. Without this line
        // every unblocked attacker's power is summed as face damage while the
        // engine prevents all of it: a false lethal-on-the-table (WIN_SCORE)
        // in the bot's most decision-critical term.
        if (state.preventAllCombatDamageThisTurn && !unpreventable) continue;
        // CR 510.1c / 615 — a SOURCE-scoped prevention shield (Farrel's
        // Mantle's "assigns no combat damage"; Falling Timber / Guard Dogs /
        // Radiant Kavu's "prevent all combat damage <X> would deal"). Source-
        // only; the damage step skips it outright. The second call reads the
        // recipient-KEYED half (issue #5410, Protective Sphere's "dealt to
        // you by a source of your choice"): an unblocked attacker's damage
        // lands on the defending player.
        if (
            sourcePreventionShieldApplies(state, atk.id, true, unpreventable) ||
            sourcePreventionShieldApplies(state, atk.id, true, unpreventable, {
                type: "player",
                id: defender.id,
            })
        )
            continue;
        // CR 615 — Ebony Horse's shield prevents all combat damage BY the
        // shielded creature as well as to it.
        if (!unpreventable && isCombatDamageImmune(state, atk.id)) continue;
        // CR 702.90b — an infect source's damage to a player is poison
        // counters, never life loss (`markInfectPoisonDamage`, state.ts).
        if (hasInfect(atk)) poison += toPlayer;
        else damage += toPlayer;
    }
    return { defender, attacker, damage, poison };
}

/** The combat damage ONE declared attacker sends at the player it attacks,
 *  given its live blockers. Unblocked → its full power. Blocked without
 *  trample → nothing (CR 509.1h). Blocked with trample → whatever is left after
 *  lethal damage is assigned to every live blocker (CR 702.19b), all of it when
 *  no blocker is left (CR 702.19d). "Lethal" is `lethalDamageThreshold`, the
 *  same arithmetic the engine's default assignment uses (`phases.ts`), so
 *  damage marked and deathtouch (CR 702.2c) count. Shared by
 *  `declaredFaceDamage` and `declaredBlockDelta` (issue #5785) so the two can
 *  never disagree about overflow. Pure. */
function playerDamageOf(
    state: GameState,
    atk: CardInstanceState,
    blocked: boolean,
    blockers: readonly CardInstanceState[],
    pass: Layer7Pass
): number {
    const atkPT = getEffectivePT(state, atk, { pass });
    const power = Math.max(0, atkPT.power);
    if (!blocked) return power;
    if (!atk.staticAbilities.includes("trample")) return 0;
    // CR 510.4 — an attacker without first or double strike that a first-
    // striking blocker kills in the first combat damage step deals no damage
    // in the second, overflow included. Counting it would over-fire
    // `lethalUnblockedDelta` against a block that wins the game.
    if (!strikesFirst(atk)) {
        const early = blockers.filter(strikesFirst);
        const earlyPower = early.reduce(
            (sum, b) =>
                sum + Math.max(0, getEffectivePT(state, b, { pass }).power),
            0
        );
        const killedEarly =
            earlyPower > 0 &&
            earlyPower >=
                lethalDamageThreshold({
                    effectiveToughness: Math.max(0, atkPT.toughness),
                    damageMarked: atk.damageMarked,
                    sourceHasDeathtouch: early.some((b) =>
                        b.staticAbilities.includes("deathtouch")
                    ),
                });
        if (killedEarly) return 0;
    }
    const atkDeathtouch = atk.staticAbilities.includes("deathtouch");
    const owed = blockers.reduce(
        (sum, b) =>
            sum +
            lethalDamageThreshold({
                effectiveToughness: Math.max(
                    0,
                    getEffectivePT(state, b, { pass }).toughness
                ),
                damageMarked: b.damageMarked,
                sourceHasDeathtouch: atkDeathtouch,
            }),
        0
    );
    return Math.max(0, power - owed);
}

/** CR 510.4 — deals damage in the first combat damage step. */
function strikesFirst(c: CardInstanceState): boolean {
    return (
        c.staticAbilities.includes("first strike") ||
        c.staticAbilities.includes("double strike")
    );
}

/**
 * The lethal-on-the-table term (issue #1489). EXACTLY ZERO unless a CONFIRMED
 * block leaves combat damage that is lethal to the defending player; on that
 * pattern it is `∓WIN_SCORE` from `viewerId`'s point of view (negative for the
 * player about to die, positive for the one about to win). See the block
 * comment above for the measurement it was designed against, why the magnitude
 * has to be terminal-scale, and the deliberate under-reporting.
 *
 * Issue #10422 — "lethal" counts the attacker's activated direct-damage reach
 * on top of the combat damage (`activatedDamageReach`): a block that leaves
 * the defender inside the reach of an untapped burn ability the attacker can
 * pay for after combat is the same loss, one activation later (CR 120.3a,
 * 704.5a). Read only when the combat damage alone is not lethal, so the
 * common position pays one battlefield scan and nothing more.
 *
 * Pure. Exported so the narrowness of its support is unit-testable in
 * isolation (ADR 0070 §5): pattern present → non-zero, pattern absent → 0.
 */
export function lethalUnblockedDelta(
    state: GameState,
    viewerId: string,
    weights: EvalWeights = DEFAULT_EVAL_WEIGHTS,
    /** Issue #4462 — see `evaluateCreature`. */
    pass: Layer7Pass = beginLayer7Pass(state),
    /** Issue #4461 — see `ManaCensusMemo`. */
    memo?: ManaCensusMemo
): number {
    const declared = declaredFaceDamage(state, pass);
    if (!declared) return 0;
    const { defender, attacker, damage, poison } = declared;
    // CR 615.1 — a live per-player prevention shield (Dark Sphere, Scarecrow)
    // can cut or erase the damage headed at the defender. Whether it MATCHES
    // depends on the source and its mode, and resolving that would mean running
    // `applyPlayerDamagePrevention`, which MUTATES state (it decrements
    // `remaining`) — illegal in a pure term. So the term declines to claim
    // lethality whenever any unspent shield is registered for the defender:
    // under-report, never over-fire. (`isCombatDamagePreventedFromSource` needs
    // no consultation here: it is queried only on the PERMANENT branch of the
    // damage step — a self-protective property of the creature being dealt
    // damage — and a PLAYER is never its target.)
    // CR 615.12 (issue #3303) — unless the GAME-scoped lock is up, in which
    // case those shields are inert whatever they match, and declining here
    // would be the same false zero this term's Fog guard above exists to
    // prevent. Nothing needs resolving: under the lock every one of them
    // prevents nothing and none of them is spent.
    if (
        !isDamageUnpreventableThisTurn(state) &&
        state.playerDamagePrevention?.some(
            (s) => s.playerId === defender.id && s.remaining > 0
        )
    ) {
        return 0;
    }
    // CR 704.5a — a player at 0 or less life loses. Damage already locked in
    // that takes the defender there is a loss, one SBA sweep early.
    // CR 120.3a (issue #10422) — so does combat damage that leaves the
    // defender within the attacker's activated burn reach.
    const lethalByLife =
        (damage > 0 && damage >= defender.life) ||
        damage + activatedDamageReach(state, attacker, defender, memo) >=
            defender.life;
    // CR 704.5c (issue #5153) — so does infect damage that takes the
    // defender's poison counters to ten.
    const lethalByPoison =
        poison > 0 &&
        (defender.poisonCounters ?? 0) + poison >= POISON_LOSS_COUNTERS;
    if (!lethalByLife && !lethalByPoison) return 0;
    if (viewerId === defender.id) return -weights.winScore;
    if (viewerId === attacker.id) return weights.winScore;
    return 0;
}

// --- Smart auto-tap source quality (issue #794, PRD #472 / ADR 0034) --------
// The color-blind `mana` term prices every untapped source at a flat W_MANA,
// so it cannot tell a *dual-purpose* source (a manland that can animate/attack)
// or a *color-flexible* source (a dual land) apart from a plain basic. Smart
// auto-tap must, among equal-tap-count covering plans, leave the more valuable
// sources untapped — so `evaluateAutoTapPosition` folds a small SOURCE-QUALITY
// bonus on top of `evaluate`, seen only on the auto-tap path (never by the
// bot's own move search, whose leaf magnitudes stay unchanged). The bonus is
// deliberately small: two plans that differ only in *which* equal-cardinality
// set of plain basics they tap stay tied (0 delta), and the demand / flexibility
// / lexicographic tie-breaks still decide those; the bonus only tips a plan that
// spares a genuinely more valuable source (Mishra's Factory, a dual land).

// `weights.sourceBreadthWeight` (issue #2683, was `W_SOURCE_BREADTH`): per
// extra distinct color an untapped source can produce (a dual land untapped
// outranks a basic). Small — only tips otherwise-equal auto-tap plans.
// `weights.sourceDualPurposeWeight` (was `W_SOURCE_DUAL_PURPOSE`): an untapped
// source that also has a non-mana activated ability (a manland that can
// animate/attack — Mishra's Factory). Larger than a color of breadth so a
// manland is spared even against a dual land, but far below a creature's
// worth so it never distorts material.

/** Bonus for the quality of the mana sources a player leaves UNTAPPED (issue
 *  #794). Sums, over each untapped mana source: its extra color breadth (CR
 *  106.4, colored producible mana beyond one) and a flat bonus if it is
 *  dual-purpose (has a non-mana activated ability). Pure; reads only the live
 *  battlefield. */
function untappedSourceQuality(
    state: GameState,
    playerId: string,
    weights: EvalWeights
): number {
    const me = state.players.find((p) => p.id === playerId);
    if (!me) return 0;
    const battlefields = state.players.map((p) => ({
        playerId: p.id,
        battlefield: p.battlefield,
    }));
    let bonus = 0;
    const permList = me.battlefield;
    for (let i = 0; i < permList.length; i++) {
        const perm = permList[i];
        bonus += sourceQuality(perm, me.battlefield, battlefields, weights);
    }
    return bonus;
}

/**
 * Static score of a post-payment position for smart auto-tap (issue #794, PRD
 * #472 / ADR 0034). Reuses the Brain's STATIC `evaluate()` (NO ISMCTS search —
 * pure, synchronous, server-safe) and adds `untappedSourceQuality`, so a plan
 * that leaves a dual-purpose or color-flexible source untapped scores strictly
 * higher than an equal-tap-count plan that taps it. This is the primary scorer
 * smart auto-tap ranks its candidate plans by; demand preservation feeds it as
 * a tie-break rather than being the sole scorer. `playerId` is the paying player
 * (whose position we optimize). Pure.
 */
export function evaluateAutoTapPosition(
    state: GameState,
    playerId: string,
    weights: EvalWeights = DEFAULT_EVAL_WEIGHTS
): number {
    return (
        evaluate(state, playerId, weights) +
        untappedSourceQuality(state, playerId, weights)
    );
}

/** The expected material + life swing of a combat ALREADY DECLARED but not yet
 *  resolved, from `viewerId`'s perspective (ADR 0020 §3). A `declare-attackers`
 *  leaf is otherwise scored on the PRE-damage snapshot, so every attack set
 *  evaluates identically and the choice falls to the noisy rollout. Folding the
 *  predicted exchange in lets the leaf tell a profitable attack from a creature
 *  walking into death. Zero when no combat is pending blocks. */
export function declaredCombatDelta(
    state: GameState,
    viewerId: string,
    weights: EvalWeights = DEFAULT_EVAL_WEIGHTS,
    /** Issue #4462 — see `evaluateCreature`. */
    pass: Layer7Pass = beginLayer7Pass(state),
    /** Issue #4461 — see `ManaCensusMemo`. */
    memo?: ManaCensusMemo
): number {
    const combat = state.combat;
    if (
        !combat ||
        !combat.confirmed ||
        combat.blockersConfirmed ||
        combat.attackerIds.length === 0
    ) {
        return 0;
    }
    // Only the active player declares attackers (CR 508.1).
    const attackerId = state.activePlayerId;
    const defender = state.players.find((p) => p.id !== attackerId);
    if (!defender) return 0;

    // Interaction-aware, HIDDEN-INFORMATION-respecting (ADR 0021, issue #229).
    // The attacker's held pump is folded into the prediction ONLY when scoring
    // from the ATTACKER's OWN perspective (`viewerId === attackerId`). That is
    // the holder reasoning about its own trick: a bait attacker held back for a
    // pump is no longer pre-judged dead, so the bot will SEND the bait into the
    // block instead of declining the attack. The DEFENDER's view
    // (`viewerId !== attackerId`) gets the UN-pumped prediction — the trick is
    // hidden, so the opponent blocks the visible 2/2 with its 3/3 rather than
    // playing around a card it cannot see (avoiding the clairvoyance / strategy-
    // fusion that would neutralise the ambush). The bot then pumps in response in
    // its block window (the reactive rollout default policy casts it; see
    // `policyValue`), trading up. Absent a castable pump both views are unchanged.
    const attackerHeld = castableHeldInteraction(
        state,
        state.players.find((p) => p.id === attackerId)!,
        memo
    );
    const ownView = viewerId === attackerId;
    const outcome = predictCombatOutcome(
        state,
        attackerId,
        defender.id,
        ownView ? attackerHeld.pump : undefined,
        pass
    );
    const value = (ids: string[], owner: PlayerState) =>
        ids.reduce((sum, id) => {
            const c = owner.battlefield.find((x) => x.id === id);
            return c
                ? sum +
                      evaluateCreature(state, c, weights.latent, pass, weights)
                : sum;
        }, 0);

    const attacker = state.players.find((p) => p.id === attackerId)!;
    // Attacker's view: it loses its dead attackers, gains the dead blockers'
    // worth (the defender's loss), the face damage removes opponent life, and
    // the damage at an attacked planeswalker removes its loyalty (CR 120.3c).
    const attackerDelta =
        value(outcome.deadBlockerIds, defender) -
        value(outcome.deadAttackerIds, attacker) +
        facePrice(defender, outcome.faceDamage, outcome.facePoison, weights) +
        walkerDamagePrice(state, defender, outcome.walkerDamage, weights, pass);

    return ownView ? attackerDelta : -attackerDelta;
}

/** The predicted exchange of a declared block — see `declaredBlockOutcome`. */
export type DeclaredBlockOutcome = {
    attacker: PlayerState;
    defender: PlayerState;
    byAttacker: Map<string, CardInstanceState[]>;
    deadAttackers: CardInstanceState[];
    deadBlockers: CardInstanceState[];
    faceDamage: number;
    /** CR 702.90b — the infect share of the face damage, landing as poison. */
    facePoison: number;
    /** CR 510.1b — damage sent at each attacked planeswalker, by walker id. */
    walkerDamage: Record<string, number>;
    pass: Layer7Pass;
};

/** The predicted exchange of a block ALREADY DECLARED (blockers confirmed,
 *  damage not yet dealt): which attackers and blockers die and what reaches
 *  the defending player, read off `state.combat.blockerAssignments` with the
 *  crude arithmetic `declaredBlockDelta` documents. `null` when no block is
 *  confirmed. Pure; no valuation — `declaredBlockDelta` prices it, and
 *  `selectRootMove`'s block-quality tie-break compares two of them axis by
 *  axis (`blockOutcomeDominates`, search.ts). */
export function declaredBlockOutcome(
    state: GameState
): DeclaredBlockOutcome | null {
    const combat = state.combat;
    if (
        !combat ||
        !combat.confirmed ||
        !combat.blockersConfirmed ||
        combat.attackerIds.length === 0
    ) {
        return null;
    }
    const attackerId = state.activePlayerId; // CR 508.1 — active player attacks.
    const attacker = state.players.find((p) => p.id === attackerId);
    const defender = state.players.find((p) => p.id !== attackerId);
    if (!attacker || !defender) return null;

    // Invert blockerId → attackerIds into attackerId → blockers (in stable
    // listed order) so each attacker's combat can be resolved independently.
    const byAttacker = blockersByAttacker(combat, defender);

    // This block resolves THIS turn, before cleanup, so a temporary combat-trick
    // buff already on a creature IS live for the exchange (ADR 0021, issue #229).
    // Use FULL effective P/T (`getEffectivePT`, temporary buffs included) here
    // — NOT the buff-excluding read the material terms use (`evaluateCreature`) —
    // so a pump cast in response to the block is reflected: it is what lets the
    // reactive rollout SEE that casting the trick saves the attacker. (The
    // material terms still exclude the buff: a +X/+X is never lasting board
    // material, only a one-combat swing, which this combat delta is.)
    let faceDamage = 0;
    // CR 702.90b — the infect share of it, which lands as poison.
    let facePoison = 0;
    // CR 510.1b — what the unblocked attackers send at a planeswalker instead.
    const walkerDamage: Record<string, number> = {};
    const deadAttackers: CardInstanceState[] = [];
    const deadBlockers: CardInstanceState[] = [];
    // One layer-7 pass for the whole exchange (issue #4462) — see
    // `evaluateWithMargin`.
    const pass = beginLayer7Pass(state);
    const ptOf = (c: CardInstanceState) => getEffectivePT(state, c, { pass });

    const atkIdList = combat.attackerIds;
    for (let i = 0; i < atkIdList.length; i++) {
        const atkId = atkIdList[i];
        const atk = attacker.battlefield.find((c) => c.id === atkId);
        if (!atk) continue;
        const blockers = byAttacker.get(atkId) ?? [];
        const atkPT = ptOf(atk);
        const infect = hasInfect(atk);
        if (blockers.length === 0) {
            // CR 510.1b — it hits what it is attacking: a planeswalker's
            // loyalty (CR 120.3c), else the player.
            const walkerId = combat.attackTargets?.[atkId];
            if (walkerId !== undefined) {
                walkerDamage[walkerId] =
                    (walkerDamage[walkerId] ?? 0) + Math.max(0, atkPT.power);
            } else if (infect) facePoison += Math.max(0, atkPT.power);
            else faceDamage += Math.max(0, atkPT.power);
            continue;
        }
        const atkPower = Math.max(0, atkPT.power);
        const atkTough = Math.max(0, atkPT.toughness);
        // Blockers' combined power vs the attacker's toughness.
        const blockPower = blockers.reduce(
            (sum, b) => sum + Math.max(0, ptOf(b).power),
            0
        );
        // "Lethal damage" is NOT raw toughness (CR 702.19b): damage already
        // marked on the creature counts, and CR 702.2c makes any nonzero
        // amount from a deathtouch source lethal. Both sides of this exchange
        // go through `lethalDamageThreshold`, the same arithmetic the real
        // assignment path uses (`gre/damageAssignment.ts`), so the bot never
        // values a combat the engine then resolves differently — a deathtouch
        // trade or a chump-block into an already-damaged blocker used to price
        // as if nothing died.
        const blockerDeathtouch = blockers.some(
            (b) =>
                Math.max(0, ptOf(b).power) > 0 &&
                b.staticAbilities.includes("deathtouch")
        );
        const atkLethal = lethalDamageThreshold({
            effectiveToughness: atkTough,
            damageMarked: atk.damageMarked,
            sourceHasDeathtouch: blockerDeathtouch,
        });
        if (blockPower >= atkLethal) deadAttackers.push(atk);
        // Attacker assigns its power to blockers in listed order, lethal first.
        // CR 510.1a — a creature with 0 power assigns no combat damage at all,
        // so it kills nothing.
        const atkDeathtouch = atk.staticAbilities.includes("deathtouch");
        let remaining = atkPower;
        for (let j = 0; j < blockers.length; j++) {
            const b = blockers[j];
            const bLethal = lethalDamageThreshold({
                effectiveToughness: Math.max(0, ptOf(b).toughness),
                damageMarked: b.damageMarked,
                sourceHasDeathtouch: atkDeathtouch,
            });
            if (atkPower > 0 && remaining >= bLethal) {
                deadBlockers.push(b);
                remaining -= bLethal;
            }
        }
        // CR 702.19b (issue #5785) — a trampler's power past lethal to EVERY
        // blocker reaches what it is attacking. Not `remaining` above: that
        // walk skips a blocker it cannot kill, but trample owes lethal to all
        // of them first. Aimed at a planeswalker (CR 508.1b), the overflow is
        // that walker's loyalty, never the player's life.
        const overflow = playerDamageOf(state, atk, true, blockers, pass);
        const walkerId = combat.attackTargets?.[atkId];
        if (walkerId !== undefined) {
            walkerDamage[walkerId] = (walkerDamage[walkerId] ?? 0) + overflow;
        } else if (infect) facePoison += overflow;
        else faceDamage += overflow;
    }

    return {
        attacker,
        defender,
        byAttacker,
        deadAttackers,
        deadBlockers,
        faceDamage,
        facePoison,
        walkerDamage,
        pass,
    };
}

/** The material + life swing of a block ALREADY DECLARED (blockers confirmed,
 *  damage not yet dealt), from `viewerId`'s perspective (ADR 0021 slice 2,
 *  issue #222). Unlike `declaredCombatDelta` — which predicts the defender's OWN
 *  sensible block off a pre-block snapshot — this scores the SPECIFIC block
 *  assignment recorded in `state.combat.blockerAssignments`, so it can rank one
 *  block against another. It is the lens the reactive rollout default policy
 *  uses to pick a SANE block; it is deliberately NOT folded into `evaluate`, so
 *  the shared leaf magnitudes (and the search reward band / issue-#138 tie-break)
 *  are unchanged. Crude on purpose, matching the Danger Clock shape: a blocked
 *  attacker dies if the blockers' total power covers its toughness; each blocker
 *  dies if the attacker's power (assigned in listed order) covers its toughness;
 *  an unblocked attacker's power hits the defender's life. Zero when no block is
 *  confirmed.
 *
 *  Lethality reads EFFECTIVE P/T (temp buffs included, like `predictCombatOutcome`)
 *  — the combat happens THIS turn while an until-end-of-turn pump is live, so a
 *  combat trick cast in response to the block MUST count here (ADR 0021 slice 3,
 *  issue #223); this is what lets the rollout policy see that holding a trick and
 *  casting it in the block step wins the exchange. The dead creatures' WORTH
 *  still comes from `evaluateCreature` (permanent P/T): you lose the base
 *  creature, not its one-turn pumped body. */
export function declaredBlockDelta(
    state: GameState,
    viewerId: string,
    weights: EvalWeights = DEFAULT_EVAL_WEIGHTS,
    /** Issue #4461 — see `ManaCensusMemo`. */
    memo?: ManaCensusMemo
): number {
    const outcome = declaredBlockOutcome(state);
    if (!outcome) return 0;
    const {
        attacker,
        defender,
        byAttacker,
        deadAttackers,
        deadBlockers,
        faceDamage,
        facePoison,
        walkerDamage,
        pass,
    } = outcome;

    const value = (cards: CardInstanceState[]) =>
        cards.reduce(
            (sum, c) =>
                sum + evaluateCreature(state, c, weights.latent, pass, weights),
            0
        );
    // Defender's view: gains the dead attackers' worth, loses its dead blockers,
    // and takes the unblocked face damage.
    //
    // NOTE (issue #1489). The lethal-on-the-table term is deliberately NOT
    // folded in here. MEASURED, this function IS the lens `selectRootMove`'s
    // block-quality tie-break ranks candidate blocks by (`blockDeltaOf`,
    // search.ts), and the life clause below is LINEAR and lethality-blind — in
    // the charter position it prices 24 incoming damage at `24 × W_LIFE = 192`
    // and therefore rates "take it and die" (−192) ABOVE "chump and live"
    // (−312). But `policyValue` (search.ts) sums `evaluate` AND
    // `declaredBlockDelta`, and `evaluate` already carries the term — folding it
    // here too would show the rollout default policy ±2·WIN_SCORE. So the tie-
    // break gets it at its own seam, `blockDeltaOf`, where it is counted once.
    const defenderDelta =
        value(deadAttackers) -
        value(deadBlockers) -
        facePrice(defender, faceDamage, facePoison, weights) -
        walkerDamagePrice(state, defender, walkerDamage, weights, pass);

    // Cautious multi-block (ADR 0021, issue #229). If the ATTACKER holds castable
    // interaction (a pump or instant removal), a block that only WINS when the
    // attacker has no trick is over-exposed: a held pump lets the attacker
    // survive AND kill the committed blockers; a held removal kills one blocker
    // so the attacker connects. The block's value is discounted by a SOFT,
    // hedged expectation of that swing — never a hard rule — so the defender
    // keeps blockers back / single-blocks when the attacker is loaded, and
    // blocks normally when the attacker is tapped out / empty-handed (no
    // castable interaction → zero penalty, current behavior).
    const caution = cautiousBlockPenalty(
        state,
        attacker,
        byAttacker,
        weights,
        pass,
        memo
    );
    const defenderDeltaHedged = defenderDelta - caution;

    return viewerId === defender.id
        ? defenderDeltaHedged
        : -defenderDeltaHedged;
}

// `weights.blockCautionFraction` (issue #2683, was `BLOCK_CAUTION_FRACTION`):
// fraction of the worst-case trick swing folded into the block valuation.
// Soft: the discount is the EXPECTED cost of an over-committed block against a
// loaded attacker, not a certainty (the attacker may have no trick, may not
// have mana, may save it). A hedged expectation, exactly as the issue
// specifies.

/** The hedged penalty subtracted from a declared block when the attacker holds
 *  castable interaction (ADR 0021, issue #229). For each attacker the defender
 *  blocks, it estimates the swing a held PUMP or held REMOVAL would cause and
 *  charges `BLOCK_CAUTION_FRACTION` of the LARGEST such swing across the block
 *  (one trick, one target — the attacker spends it where it hurts most):
 *
 *    * held pump — applied to a blocked attacker the defender's blockers would
 *      otherwise kill, the attacker SURVIVES and its (pumped) power now kills the
 *      committed blockers: the swing is the blockers the defender now loses for
 *      nothing PLUS the attacker it no longer trades away.
 *    * held removal — one of the defender's blockers on a multi-block is killed
 *      in response; if removing it lets the attacker LIVE, the swing is that
 *      blocker (lost for nothing) plus the attacker no longer killed.
 *
 *  Crude and valuation-light, matching the rest of the predictor. Zero when the
 *  attacker has no castable interaction, so a tapped-out / empty-handed attacker
 *  is blocked normally. */
function cautiousBlockPenalty(
    state: GameState,
    attacker: PlayerState,
    blockersByAttacker: Map<string, CardInstanceState[]>,
    weights: EvalWeights,
    pass: Layer7Pass,
    memo: ManaCensusMemo | undefined
): number {
    const held = castableHeldInteraction(state, attacker, memo);
    if (!held.pump && !held.removal) return 0;

    const cval = (c: CardInstanceState) =>
        evaluateCreature(state, c, weights.latent, pass, weights);
    // Lasting P/T — until-boundary buffs excluded (ADR 0020 §2).
    const lastingPT = (c: CardInstanceState) =>
        getEffectivePT(state, c, { includeTemporary: false, pass });
    let worstSwing = 0;

    blockersByAttacker.forEach((blockers, atkId) => {
        if (blockers.length === 0) return;
        const atk = attacker.battlefield.find((c) => c.id === atkId);
        if (!atk) return;
        const atkPT = lastingPT(atk);
        const atkPower = Math.max(0, atkPT.power);
        const atkTough = Math.max(0, atkPT.toughness);
        const blockPower = blockers.reduce(
            (sum, b) => sum + Math.max(0, lastingPT(b).power),
            0
        );
        // This block, with no trick, kills the attacker — the exchange the
        // defender is counting on. Only such a block is exposed to a flip.
        const blockKillsAttacker = blockPower >= atkTough;
        if (!blockKillsAttacker) return;

        // Held pump: attacker survives (toughness raised past the block power)
        // and its raised power now kills the blockers in listed order.
        if (held.pump) {
            const survives = blockPower < atkTough + held.pump.toughness;
            if (survives) {
                let remaining = atkPower + held.pump.power;
                const lostBlockers: CardInstanceState[] = [];
                for (let i = 0; i < blockers.length; i++) {
                    const b = blockers[i];
                    const bT = Math.max(0, lastingPT(b).toughness);
                    if (remaining >= bT) {
                        lostBlockers.push(b);
                        remaining -= bT;
                    }
                }
                // Swing: the attacker the defender no longer kills + the blockers
                // it now loses for nothing.
                const swing =
                    cval(atk) + lostBlockers.reduce((s, b) => s + cval(b), 0);
                if (swing > worstSwing) worstSwing = swing;
            }
        }

        // Held removal: kill the single biggest committed blocker; if doing so
        // drops the block below lethal, the attacker lives and the removed
        // blocker is lost for nothing.
        if (held.removal) {
            const biggest = blockers
                .slice()
                .sort((a, b) => lastingPT(b).power - lastingPT(a).power)[0];
            const remainingPower =
                blockPower - Math.max(0, lastingPT(biggest).power);
            if (remainingPower < atkTough) {
                const swing = cval(atk) + cval(biggest);
                if (swing > worstSwing) worstSwing = swing;
            }
        }
    });

    return weights.blockCautionFraction * worstSwing;
}

/** Pure material margin from `playerId`'s view: sum(self terms) − sum(opp
 *  terms), with NO terminal win/loss offset. Unlike `evaluate`, this never
 *  saturates — a creature's worth of material is the same delta whether the
 *  position is even or decided. The ISMCTS search (issue #138) accumulates it
 *  per edge to break ties between candidates whose win/loss outcome is identical
 *  but whose surviving material differs (e.g. a free chump attack vs passing). */
export function materialMargin(
    state: GameState,
    playerId: string,
    weights: EvalWeights = DEFAULT_EVAL_WEIGHTS
): number {
    const me = state.players.find((p) => p.id === playerId);
    const opp = state.players.find((p) => p.id !== playerId);
    if (!me || !opp) return 0;
    const pass = beginLayer7Pass(state);
    const memo = newManaCensusMemo();
    const generated = generatedCorrectionFor(state, playerId, weights, memo);
    return (
        playerScore(state, me, weights, "own", pass, memo, generated.self) -
        playerScore(state, opp, weights, "observed", pass, memo, generated.opp)
    );
}

/** `playerId`'s view of a position, decomposed into per-player, per-term
 *  contributions plus the relational Danger Clock and the final `evaluate`
 *  value. Pure read used only by the DecisionTrace debug view — it never feeds
 *  the search itself. `margin` is the pre-terminal material difference
 *  (sum(self) − sum(opp)); `danger` is the signed Danger Clock term (ADR 0018,
 *  positive = the player holds the faster clock); `total` is the full
 *  `evaluate(state, playerId)`. In an open position `total = margin + danger`
 *  plus whatever the narrow combat terms contribute — `declaredCombatDelta`
 *  (a combat pending blocks) or `lethalUnblockedDelta` (a confirmed block that
 *  leaves lethal damage, issue #1489), each zero off its own pattern; in a
 *  terminal one the win/loss offset dominates and `danger` is omitted. */
export type PositionBreakdown = {
    self: EvalTerms;
    opp: EvalTerms;
    margin: number;
    danger: number;
    total: number;
};

export function evaluateBreakdown(
    state: GameState,
    playerId: string,
    weights: EvalWeights = DEFAULT_EVAL_WEIGHTS
): PositionBreakdown {
    const me = state.players.find((p) => p.id === playerId);
    const opp = state.players.find((p) => p.id !== playerId);
    const empty: EvalTerms = {
        life: 0,
        hand: 0,
        creatures: 0,
        permanents: 0,
        mana: 0,
        finiteManaUses: 0,
        manaDevelopment: 0,
        colorCoverage: 0,
        flexibility: 0,
        combatReserve: 0,
        landTempo: 0,
        library: 0,
        poison: 0,
        energy: 0,
        graveyard: 0,
        graveyardReach: 0,
        manaSet: 0,
        generated: 0,
    };
    if (!me || !opp) {
        return { self: empty, opp: empty, margin: 0, danger: 0, total: 0 };
    }
    const pass = beginLayer7Pass(state);
    const memo = newManaCensusMemo();
    const generated = generatedCorrectionFor(state, playerId, weights, memo);
    const self = playerTerms(
        state,
        me,
        weights,
        "own",
        pass,
        memo,
        generated.self
    );
    const oppTerms = playerTerms(
        state,
        opp,
        weights,
        "observed",
        pass,
        memo,
        generated.opp
    );
    const margin = sumTerms(self) - sumTerms(oppTerms);
    return {
        self,
        opp: oppTerms,
        margin,
        danger: dangerClock(state, playerId, pass),
        total: evaluate(state, playerId, weights, memo),
    };
}
