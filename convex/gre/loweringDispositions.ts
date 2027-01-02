// Every field of the five state shapes the Lowering reads — the game, the
// player, the card, the stack object and the combat — declares its **Lowering
// Disposition** (ADR 0189, glossary): one row per key, in a table typed as a
// TOTAL record over the shape's keys, so `tsc` reds on a field nobody decided
// about.
//
//  - **lowered**: the Scenario Spec carries it and the rebuild restores it —
//    directly (`specFromState` writes it into a spec field) or as rebuild
//    behaviour (`buildStateFromScenario` regenerates it from what IS carried).
//    A lowered field can still have a SHAPE the spec cannot carry (a second
//    companion, an instance-keyed restricted-mana unit): `specFromState` names
//    that shape in `dropped` on its own line.
//  - **inert**: it changes neither the legal moves nor the outcome of any move
//    — pure bookkeeping — with the written reason a reviewer can challenge.
//    Inert is the narrow case: a field that leaves the candidates alone but
//    changes what they DO (a "prevent all combat damage this turn") never is.
//  - **inexpressible**: the spec cannot carry it, so a position carrying it is
//    REFUSED (`state-not-captured`, `gre/ai/verdicts/lowering.ts`) rather than
//    approximated past. The row names the issue that will lower it, or the
//    permanent reason it never will be.
//
// The first classification FAILS CLOSED: a field whose inertness is in doubt is
// inexpressible, tracked by its field FAMILY's issue (one constant per family
// below, named by mechanic) until that issue lowers it. Moving a field to
// `lowered` is that issue's work — a spec field, the lowering, the builder
// seed, and the round-trip proof.
//
// The pending rows ONLY SHRINK (issue #12485): `check:lowering-ratchet` refuses
// a diff that parks a field behind an issue, so a new field lands `lowered`,
// `inert`, or permanently out of scope. Every `lowered` row owes a specimen in
// the generated round-trip (`loweringRoundTrip.test.ts`). The ratchet loads
// this module from a temporary directory: its imports stay type-only.
//
// The residue allowlists `specFromState` and the lowering sweep read are
// DERIVED from these tables (`capturedKeys`), never hand-written; the keys a
// projected client state adds on top of the engine types stay a separate,
// named tail per type (`*_WIRE_ONLY_KEYS`).

import type {
    ScenarioCastModeFlag,
    ScenarioSpellDepartureFlag,
    ScenarioStackItem,
} from "../debugScenarioSpec";
import type {
    SlimBattlefieldCard,
    SlimExileCard,
    SlimGraveyardCard,
    SlimHandCard,
    SlimLibraryCard,
} from "../gameProjections";
import type {
    CardInstanceState,
    GameState,
    PlayerState,
    StackItem,
} from "./state";

/** What the Lowering does with one state field (ADR 0189). */
export type LoweringDisposition =
    | { readonly kind: "lowered" }
    | { readonly kind: "inert"; readonly reason: string }
    | {
          readonly kind: "inexpressible";
          /** The issue whose slice lowers this field. */
          readonly trackedBy: `issue #${number}`;
      }
    | {
          readonly kind: "inexpressible";
          /** Why the spec will never carry it. */
          readonly outOfScope: string;
          /** Set only where EVERY position carries the field, so refusing on
           *  it would refuse every decision: the reason the position is judged
           *  anyway. Its loss stays a `dropped` note, never a refusal. */
          readonly judgedAnyway?: string;
      };

/** A field the spec does not carry, whatever the reason. */
type NotLowered = Exclude<LoweringDisposition, { readonly kind: "lowered" }>;

const LOWERED: LoweringDisposition = { kind: "lowered" };
/** An inexpressible field tracked by the issue that will lower it. */
function pending(trackedBy: `issue #${number}`): NotLowered {
    return { kind: "inexpressible", trackedBy };
}
function inert(reason: string): NotLowered {
    return { kind: "inert", reason };
}

// The field families of PRD issue #11509, cut from the modern sweep's ranking
// (`docs/research/lowering-sweep-modern-round-robin.md`): one issue per family,
// in the sweep's order. A row leaves its family only by becoming `lowered`,
// `inert` or permanently out of scope.

/** How a permanent was cast and its entry riders. */
const CAST_ROUTE = pending("issue #12464");
/** Zone-change riders and linked exile. */
const ZONE_CHANGE_RIDERS = pending("issue #12466");
/** Mid-flight windows and queues. */
const MID_FLIGHT_WINDOWS = pending("issue #12472");
/** Copy, transform and multi-face overlays. */
const COPY_AND_FACE_OVERLAYS = pending("issue #12475");
/** Stack-object facts: copies, delayed triggers, cast riders. */
const STACK_OBJECT_FACTS = pending("issue #12963");

const OUT_OF_SCOPE_GAME_OVER: LoweringDisposition = {
    kind: "inexpressible",
    outOfScope:
        "a finished game owes no decision, so there is no position to judge",
};

const LIBRARY: LoweringDisposition = {
    kind: "inexpressible",
    outOfScope:
        "library contents and order are hidden information a Scenario Spec does not carry (ADR 0189); only an open look's window, or the whole library an open search looks at, is lowered, by name",
    judgedAnyway:
        "every position has a library, and the Bot decides without seeing its order: the loss is a `dropped` note, never a refusal",
};

/** CR 615 / 614 / 701.19 (issue #12476) — the prevention, redirection,
 *  regeneration and replacement shields a resolved effect left standing,
 *  LOWERED: the game's lists into `spec.damageShields`, one key per engine
 *  field (`lowerDamageShields`, re-seeded by `seedDamageShields`), the card's
 *  into `ScenarioCard.overlays`. A list naming an object the spec cannot
 *  place refuses by name. */
const DAMAGE_SHIELDS: LoweringDisposition = LOWERED;

/** CR 508.1c / 508.1d / 509.1a / 509.1b / 509.1c (issue #12482) — the turn-
 *  and combat-scoped rules about who must or cannot attack or block, LOWERED:
 *  the game's into `spec.combatRules`, the card's into
 *  `ScenarioCard.combatRules`, each key named after its field
 *  (`gre/scenarioCombatRules.ts`). One naming an object or player the spec
 *  cannot say refuses by name. */
const COMBAT_RULES: LoweringDisposition = LOWERED;

/** CR 601.3 / 400.11b / 723.3a (issue #12481) — the permissions to cast or play
 *  a card from a zone other than the hand, LOWERED by
 *  `gre/scenarioCastPermissions.ts`: the card's into
 *  `ScenarioCard.castPermission` (or the one-flag knob that stages exactly
 *  it), a permanent's prepared designation into `ScenarioCard.prepared` where
 *  it is not what the card enters as, the game's into the spec fields of the
 *  same names. A player no seat names, or a spent use whose source is there
 *  but cannot be named, refuses by name. */
const CAST_PERMISSIONS: LoweringDisposition = LOWERED;

/** CR 500.7 / 500.8 / 502.3 / 504.1 / 611.2b / 614.10 / 614.10a (issue
 *  #12484) — what comes after the decision in the turn order, LOWERED: the
 *  game's into `spec.turnStructure` (the extra turns and phases, the skipped
 *  draw step and, off the player, each seat's skipped turns), the card's into
 *  `ScenarioCard.turnStructure` (the permanent that will not untap), each key
 *  named after its field (`gre/scenarioTurnStructure.ts`). One naming a
 *  player or a source the spec cannot say refuses by name. */
const TURN_STRUCTURE: LoweringDisposition = LOWERED;
/** CR 601.2f / 609.4b / 614.1a / 106.6 (issue #12483) — the effects that
 *  change what a spell costs or what mana pays for it, LOWERED: the game's
 *  into `spec.manaModifiers`, the mana a battery noted into
 *  `ScenarioCard.notedMana`, each key named after its field
 *  (`gre/scenarioManaModifiers.ts`). One naming an object or player the spec
 *  cannot say refuses by name. */
const COST_AND_MANA_MODIFIERS: LoweringDisposition = LOWERED;

/** `GameState`, every key. */
export const GAME_STATE_DISPOSITIONS: Readonly<
    Record<keyof GameState, LoweringDisposition>
> = {
    // Structural — always present, not itself residue.
    players: LOWERED,
    // Lowered into the spec directly.
    turn: LOWERED,
    phase: LOWERED,
    rngSeed: LOWERED,
    // CR 102.1 / 117.1 / 117.4 (issue #3454) — lowered directly too, into
    // `activePlayer` / `priority` / `passCount`.
    activePlayerId: LOWERED,
    priorityPlayerId: LOWERED,
    passCount: LOWERED,
    // CR 103.1 — lowered into `startingPlayer`.
    startingPlayerId: LOWERED,
    // CR 724.1 (issue #8446) — the ACTIVE control is lowered into
    // `turnControl`; a pending one is turn-scheduling residue reported in
    // `dropped`.
    turnControls: LOWERED,
    scheduledExtraTurns: TURN_STRUCTURE,
    // CR 702.40a (issue #3449) — lowered into `stormCount`, the Storm tally of
    // spells cast by any player this turn.
    spellsCastThisTurn: LOWERED,
    // CR 120.3a / 119.3 / 700.4 / 508.1a (issue #3453) — the retrospective
    // per-turn tallies, each lowered into the spec field of the SAME NAME and
    // rebuilt from it, so none of them is live-only residue any more.
    damageDealtToPlayerThisTurn: LOWERED,
    artifactDamageToPlayerThisTurn: LOWERED,
    lifeGainedThisTurn: LOWERED,
    deathsThisTurn: LOWERED,
    permanentsToGraveyardThisTurn: LOWERED,
    creatureAttackedThisTurn: LOWERED,
    // CR 608.2 (issue #3453) — lowered PER CARD, into each source's own
    // `abilityResolutions` entry, because the store's key carries an instance
    // id the rebuild reallocates. Allowlisted for the shape that round-trips,
    // like `drawnThisTurn` below; the tallies whose source is in no lowered
    // zone at all keep their own bespoke report in `specFromState`, since a
    // blanket entry here would swallow them silently.
    abilityResolutionCounts: LOWERED,
    // CR 508.1 / 509.1 (issue #3458) — lowered into `combat`, whose own
    // sub-fields have their own table (`COMBAT_STATE_DISPOSITIONS`).
    combat: LOWERED,
    // CR 405.1 / 601.2 (issue #3513) — lowered into `spec.stack`, with a
    // per-item, per-field residue report for what it cannot carry
    // (`lowerStack`, over `STACK_ITEM_DISPOSITIONS`). Allowlisted for the shape that round-trips, like
    // `combat` and `continuousEffects` above.
    stack: LOWERED,
    // Not lowered. Each of these is named by its OWN `dropped` line in
    // `specFromState` (`BESPOKE_REPORTED_GAME_KEYS`) rather than the generic
    // one, and refuses like any other inexpressible field. A payment
    // mid-flight and an unordered trigger batch refuse earlier still, as a
    // `stack-not-lowerable` blocker.
    pendingCast: MID_FLIGHT_WINDOWS,
    pendingActivation: MID_FLIGHT_WINDOWS,
    fundedActivation: MID_FLIGHT_WINDOWS,
    pendingCompanionPay: MID_FLIGHT_WINDOWS,
    // Rides only beside the announcement containers above, and
    // `saveGameState` re-derives it once the rebuilt game parks again.
    announcementLibraryTops: inert(
        "rides only beside the announcement containers, and `saveGameState` re-derives it once the rebuilt game parks again"
    ),
    // CR 603.3d — lowered as `spec.triggerTargetAnnouncement` in the one
    // shape a spec can declare; any other selection keeps its own line.
    pendingTarget: LOWERED,
    // CR 608.2 — lowered by `lowerStack` as the top object's resolution
    // checkpoint, or a `pendingChoices` stack blocker.
    pendingChoices: LOWERED,
    pendingTriggerBatch: MID_FLIGHT_WINDOWS,
    pendingReflexiveTriggers: MID_FLIGHT_WINDOWS,
    madnessCastWindow: MID_FLIGHT_WINDOWS,
    reboundCastWindow: MID_FLIGHT_WINDOWS,
    // CR 603.7a (issue #12470) — `ScenarioSpec.delayedTriggers`, every
    // object a spec reference; a trigger naming what the spec cannot place,
    // or whose `resolve()` body reads its payload in code, refuses by name.
    delayedTriggers: LOWERED,
    // CR 114.2 / 114.4 (issue #12477) — `spec.emblems`, each by registry key
    // and owner seat, re-put into the command zone through the engine's write
    // path (`seedPlayerDesignations`). A key the registry does not know
    // refuses by name.
    emblems: LOWERED,
    gameOver: OUT_OF_SCOPE_GAME_OVER,
    extraTurns: TURN_STRUCTURE,
    extraPhases: TURN_STRUCTURE,
    extraCombatsThisTurn: TURN_STRUCTURE,
    // CR 117.3c / 117.4 / 733.1a (issue #12480) — the auto-pass intents,
    // each lowered into the spec field of the same name, the player by seat
    // and a Pass Until Action baseline as `spec.stack` indices
    // (`gre/scenarioClientAutomation.ts`). Not inert: the drain takes passes
    // by them, so the same move resolves a different stack without them.
    autoPassPlayers: LOWERED,
    singleShotAutoPass: LOWERED,
    queuedEndTurn: LOWERED,
    passUntilAction: LOWERED,
    queuedPassUntilAction: LOWERED,
    // Rebuild bookkeeping — internal id/seq allocators and derived caches
    // `buildStateFromScenario`/`saveGameState` always regenerate fresh from
    // the rebuilt board; their absolute value on the LIVE state carries no
    // game-visible meaning of its own to preserve.
    mulligan: inert(
        "describes the RELOAD TARGET game's mulligan, not the captured position"
    ),
    rngCounter: inert(
        "the PRNG cursor; the rebuild restarts it from the lowered `rngSeed`, so a random outcome is drawn from the same distribution"
    ),
    nextGrantSeq: inert("an id allocator the rebuild regenerates fresh"),
    nextDelayedSeq: inert("an id allocator the rebuild regenerates fresh"),
    nextTokenSeq: inert("an id allocator the rebuild regenerates fresh"),
    nextEmblemSeq: inert("an id allocator the rebuild regenerates fresh"),
    nextWorldSeq: inert("an id allocator the rebuild regenerates fresh"),
    nextInstanceId: inert("an id allocator the rebuild regenerates fresh"),
    pendingEvents: inert(
        "the engine's internal event queue, drained before every stable point the lowering runs on"
    ),
    expectedInput: inert(
        "a derived cache (ADR 0047) `saveGameState` recomputes from the rebuilt board"
    ),
    // CR 608.2h / 111.12 (ADR 0086, issue #3453) — the last-known COPIABLE
    // values of permanents that have LEFT the battlefield, keyed by the
    // instance id each had there. Rebuild bookkeeping by the same test as the
    // allocators above: `buildStateFromScenario` reassigns every id and the
    // rebuilt board has no departures, so not one key could still name an
    // object — the value carries no game-visible meaning to preserve, and the
    // builder clears it for exactly that reason. Its single consumer is a
    // `createTokenCopyOf` call from a resolving ability (`lastKnownCopiable:
    // true`), i.e. an item ON THE STACK or a delayed trigger — both already
    // reported as not lowered, so the loss is named where it is real.
    lastKnownCopiable: inert(
        "keyed by instance ids the rebuild reassigns, and the rebuilt board has no departures, so no key could still name an object"
    ),
    // ADR 0053 (issue #5661) — the last pile pick, read only by the client's
    // confirmation toast. No rule reads it, so a rebuilt position loses
    // nothing game-visible by starting without one.
    lastPileChoice: inert(
        "display-only: read by the client's confirmation toast, never by a rule"
    ),
    // Issue #8956 — display-only, like `lastPileChoice`.
    lastChoiceAnnouncement: inert("display-only: no rule reads it"),
    // PRD #11621 § A — display-only Feedback Events of the last save, and
    // the engine's unsaved draft of them: no rule reads either.
    feedbackEvents: inert(
        "display-only Feedback Events of the last save: no rule reads them"
    ),
    feedbackDraft: inert(
        "the engine's unsaved draft of the Feedback Events: no rule reads it"
    ),
    // The end-of-game life series (`gre/gameRecord.ts`): display-only, no
    // rule reads it, and it describes the game that reached the position,
    // which a rebuild does not replay — the builder re-begins it.
    lifeSeries: inert(
        "the end-of-game life series: display-only, no rule reads it"
    ),
    // CR 514.3a (issue #2472, issue #3453) — the within-cleanup resume marker,
    // meaningful only while it EQUALS `state.turn`, which only holds inside
    // that turn's CLEANUP step. A scenario places a position before its
    // cleanup, so the rebuild's correct value is "not run yet" — the builder
    // clears it and `finalizeCleanup` re-stamps it when the turn ends. The one
    // position where the live value is load-bearing, a capture taken in the
    // CR 514.3a priority window itself, is reported and refused on its own.
    cleanupBookkeepingTurn: inert(
        "stale everywhere but inside its own turn's cleanup step; that one capture is reported and refused by its own check in `specFromState`"
    ),
    // CR 611.2a / 613 (issue #3488) — the Continuous Effects Registry, lowered
    // into `spec.continuousEffects` for the two provenances a resolved spell
    // leaves behind and reported PER ENTRY for everything else
    // (`lowerContinuousEffects`). Allowlisted for the shape that round-trips,
    // like `abilityResolutionCounts` and `drawnThisTurn`: the blanket line this
    // replaced named the whole field and fired identically for a board
    // carrying nothing that matters and for one whose decisive pump was gone.
    continuousEffects: LOWERED,
    // CR 601.3b — lowered into `spec.castTimingFlashGrants` by
    // `lowerCastTimingFlashGrants`, which reports the one shape it cannot
    // name (a grant to an unseated player) on its own line.
    castTimingFlashGrants: LOWERED,
    // Not lowered, and not reported by a bespoke line: the generic
    // `game state: live-only state not captured (…)` line names them.
    queuedCopyRetargets: MID_FLIGHT_WINDOWS,
    pendingMeldArrangements: MID_FLIGHT_WINDOWS,
    pendingGraveyardArrangements: MID_FLIGHT_WINDOWS,
    priorityAfterTriggerAnnouncement: MID_FLIGHT_WINDOWS,
    // CR 701.20a — the reveal/look dialog channel. What a reveal made public
    // lasts in each card's own `knownTo`; this list is only the dialog the
    // client shows until dismissed. Its one rule reader,
    // `publicRevealAudience`, is called only by placements that run inside a
    // resolution (`putLibraryCardsOnTop`, `putHandCardOnTopOfLibrary`, the
    // hand-to-library branch of `moveCardWithGraveyardReplacement`), and
    // `resolveTopOfStack` clears the channel before any of them runs, so a
    // stable point's entries are never read. The Bot ignores it
    // (`IGNORED_STATE_KEYS`), the loop fingerprint compares live states only,
    // and the rebuild opens no dialog, as after a dismissal.
    pendingReveals: inert(
        "display-only dialog: its one rule reader, `publicRevealAudience`, is called only by placements inside a resolution (`putLibraryCardsOnTop`, `putHandCardOnTopOfLibrary`, `moveCardWithGraveyardReplacement`), and `resolveTopOfStack` clears the channel before any; its other readers are the client overlay, the Bot's `IGNORED_STATE_KEYS` and the loop fingerprint, which compares live states only"
    ),
    nextRevealSeq: inert(
        "an id allocator for reveal announcements; the client dismisses by it, no rule reads it"
    ),
    preventionEffects: DAMAGE_SHIELDS,
    damageSourceLki: inert(
        "transient: set around one damage event and never present at a stable point"
    ),
    targetPreventionShields: DAMAGE_SHIELDS,
    playerDamagePrevention: DAMAGE_SHIELDS,
    preventionTallies: DAMAGE_SHIELDS,
    // CR 302.6 / 400.7 (issue #12463) — the control-change break ledger,
    // lowered as each named card's own `controlChangedThisTurn` flag (the
    // rebuild reassigns instance ids) and re-keyed as the card is placed. An
    // id naming no lowered card — one now in a library — names no object
    // `hasControlledSinceTurnStart` can be asked about.
    controlChangedThisTurn: LOWERED,
    // CR 119.3 (issue #12463) — lowered into each seat's `turnHistory` slice.
    lifeLostThisTurn: LOWERED,
    damageRedirections: DAMAGE_SHIELDS,
    replacementOrderDecisions: MID_FLIGHT_WINDOWS,
    suspendedCostPayment: MID_FLIGHT_WINDOWS,
    combatBlockRestrictions: COMBAT_RULES,
    blocksPredeterminedThisCombat: COMBAT_RULES,
    blocksDeclaredByAttacker: COMBAT_RULES,
    // CR 614.1a / 701.9a — the spec's per-seat `playerPreferences`: the
    // discard-routing opt-out a "may … instead" replacement reads.
    playerPreferences: LOWERED,
    pendingUntapStep: MID_FLIGHT_WINDOWS,
    pendingCleanupDiscard: MID_FLIGHT_WINDOWS,
    pendingExtraCleanupStep: MID_FLIGHT_WINDOWS,
    drawLookReplacements: DAMAGE_SHIELDS,
    landManaRidersThisTurn: COST_AND_MANA_MODIFIERS,
    // CR 101.2 — the cache of a battlefield-derived land lock (Worms of the
    // Earth): rebuild behaviour, `buildStateFromScenario` re-derives it from
    // the placed permanents (`refreshLandPlayLock`).
    landPlayLocked: LOWERED,
    preventAllCombatDamageThisTurn: DAMAGE_SHIELDS,
    damageUnpreventableThisTurn: DAMAGE_SHIELDS,
    sourcePreventionShields: DAMAGE_SHIELDS,
    recipientPreventionShields: DAMAGE_SHIELDS,
    // CR 601.3 / 602.5 / 514.2 — the spec's `cannotCastSpellsThisTurn` /
    // `cannotActivateAbilitiesThisTurn`, the player by seat
    // (`gre/scenarioPlayerRestrictions.ts`).
    cannotCastSpellsThisTurn: LOWERED,
    cannotActivateAbilitiesThisTurn: LOWERED,
    // CR 305.2 / 305.1 — lowered into the spec's per-seat
    // `extraLandDropsThisTurn` / `cannotPlayLandsThisTurn` and rebuilt from
    // them, so a decision after Explore resolved is judged, not refused.
    cannotPlayLandsThisTurn: LOWERED,
    extraLandDropsThisTurn: LOWERED,
    outsideGamePlaysThisTurn: CAST_PERMISSIONS,
    skipDrawStepThisTurn: TURN_STRUCTURE,
    graveyardPlayPermissionThisTurn: CAST_PERMISSIONS,
    graveyardPlayPermissionUsesThisTurn: CAST_PERMISSIONS,
    combatDamageRedirectToPermanent: DAMAGE_SHIELDS,
    // CR 603.7 / 514.2 (issue #12470) — `ScenarioSpec.turnScopedTriggerGrants`.
    turnScopedTriggerGrants: LOWERED,
    damageCapShields: DAMAGE_SHIELDS,
    playerAttackRequirements: COMBAT_RULES,
    // CR 702.16b / 611.2c / 611.2a — the spec's fields of the same names,
    // the player by seat (`gre/scenarioPlayerRestrictions.ts`).
    playerProtectionFromEverything: LOWERED,
    spellCounterImmunityThisTurn: LOWERED,
    nextSpellCounterImmunityThisTurn: LOWERED,
    playerRestrictions: LOWERED,
    spellCostReductionsThisTurn: COST_AND_MANA_MODIFIERS,
    spellCostReductionsUntilNextTurn: COST_AND_MANA_MODIFIERS,
    spellManaSubstitutionGrants: COST_AND_MANA_MODIFIERS,
    manaSubstitutionGrantsThisTurn: COST_AND_MANA_MODIFIERS,
    manaProductionColorThisTurn: COST_AND_MANA_MODIFIERS,
    allCreaturesMustAttack: COMBAT_RULES,
    cantAttackThisTurn: COMBAT_RULES,
    cantAttackThisCombat: COMBAT_RULES,
    allCreaturesCantBlockThisTurn: COMBAT_RULES,
    destroyReplacementShields: DAMAGE_SHIELDS,
    graveyardBoundRedirectThisTurn: DAMAGE_SHIELDS,
    combatDamageImmunity: DAMAGE_SHIELDS,
    // CR 603.7 / 514.2 (issue #12470) — `ScenarioSpec.damageTriggeredLifegain`.
    damageTriggeredLifegain: LOWERED,
    phasedOut: ZONE_CHANGE_RIDERS,
    // CR 610.3 / 603.7a (issue #12466) — `ScenarioSpec.exileHeld`, each
    // object a spec reference resolved to its rebuilt instance; a record
    // naming an object the spec cannot place refuses the position.
    exileHeld: LOWERED,
    // CR 726.1 / 726.3 / 610.3b (issue #12477) — `spec.monarch` and
    // `spec.monarchCrownings`, the seat and the crown-change count an "until
    // an opponent becomes the monarch" exile measures against.
    monarchId: LOWERED,
    monarchSourceCardId: inert(
        "a cosmetic print pin: its one reader (`buildMonarchDrawStackItem`) stamps it as the draw tile's `sourcePrintId` art, which no rule reads"
    ),
    monarchCrownings: LOWERED,
    // CR 726.3 / 610.3 — `spec.monarchReturnWatch`, the source a zone
    // reference keyed to the same rebuilt object as its `exileHeld` record. A
    // source the spec cannot place refuses by name.
    monarchReturnWatch: LOWERED,
    // CR 702.131c — `spec.cityBlessing`, per seat.
    cityBlessingIds: LOWERED,
    // CR 732.1 — `spec.dayNight`.
    dayNight: LOWERED,
    previousTurnActiveSpells: inert(
        "recorded and consumed inside one turn change (`advanceTurn` → `untapStep`): no stable position carries it"
    ),
    // CR 702.179d (issue #12463) — lowered into `turnHistory` when it names
    // the current turn; an older stamp reads as none (its only reader compares
    // it with `turn`), so it is left out.
    speedTriggeredOnTurn: LOWERED,
    // CR 601.2i — `turnHistory.lastSpellCastColors`, read by the colour lock.
    lastSpellCastThisTurn: LOWERED,
    // CR 305.1 / 614.12a (issue #15033) — `spec.landEntry`: a land PLAYED
    // with an empty stack, parked on its as-enters choices with none answered
    // yet, lowered into the zone it was played from and replayed
    // (`lowerLandEntry`, `replayDeclaredLandEntry`). Every other parked shape
    // (an effect's, a token's or a spell's entry, a play from the top of the
    // library or inside a resolution, an entry partway through its choices)
    // refuses by name.
    stagedEntries: LOWERED,
    deckColorKnowledge: inert(
        "search-only, stamped onto a determinized world by `determinize` and never persisted; the rebuilt position is searched the same way"
    ),
    // ADR 0077 / CR 603.3b / 404.3 — the spec's per-seat `seatSkipPrefs`
    // (the windows the drain passes for the seat) and `autoOrderSeats` (the
    // orderings the engine answers instead of prompting).
    seatSkipPrefs: LOWERED,
    autoOrderSeatIds: LOWERED,
};

/** `PlayerState`, every key — the level that had no exhaustiveness guard
 *  before this table. */
export const PLAYER_STATE_DISPOSITIONS: Readonly<
    Record<keyof PlayerState, LoweringDisposition>
> = {
    id: LOWERED,
    name: inert(
        "the RELOAD TARGET game's own player record, not the captured position"
    ),
    bgColor: inert(
        "the RELOAD TARGET game's own player record, not the captured position"
    ),
    life: LOWERED,
    hand: LOWERED,
    library: LIBRARY,
    graveyard: LOWERED,
    exile: LOWERED,
    battlefield: LOWERED,
    // CR 106.4 / 106.6 (issue #3460) — lowered into the spec's own `manaPool`
    // and `restrictedMana` pairs and rebuilt from them, so neither is
    // live-only residue any more. `manaPool` is a blanket entry (every pool is
    // expressible); `restrictedMana` is not quite — an INSTANCE-keyed unit
    // (Ice Cauldron) survives no rebuild and is reported by its own check in
    // `specFromState`, the `drawnThisTurn` shape.
    manaPool: LOWERED,
    restrictedMana: LOWERED,
    poisonCounters: LOWERED,
    speed: LOWERED,
    enduringStory: LOWERED,
    experienceCounters: LOWERED,
    // CR 107.14 — lowered into the spec's `energy` pair and rebuilt from it.
    energyCounters: LOWERED,
    // CR 305.2 (issue #3446) — lowered by `specFromState` into `landsPlayed`
    // and rebuilt from it, so it is no longer live-only residue.
    landsPlayedThisTurn: LOWERED,
    // CR 601.2i / 118.9 (issue #3449) — lowered into the spec's own
    // `spellsCastThisTurn` / `spellsCastThisGame` per-seat pairs. Any value of
    // either is expressible, so these are blanket entries, unlike
    // `drawnThisTurn` below whose expressible shape is a single card.
    spellsCastThisTurn: LOWERED,
    spellsCastThisGame: LOWERED,
    // The end-of-game counts (`gre/gameRecord.ts`): display-only, no rule
    // reads them; the rebuild starts them from nothing, like the series.
    gameCounts: inert(
        "the end-of-game counts: display-only, no rule reads them"
    ),
    // CR 508.1c / 500.1 (issue #3450) — Arboria's two qualifying-action flags
    // and the seat's own turn count, lowered into the spec keys of the same
    // name. Blanket entries: every value of each is expressible.
    qualifyingActionThisTurn: LOWERED,
    qualifyingActionLastTurn: LOWERED,
    turnsTaken: LOWERED,
    // Revolt, an ability word (CR 207.2c) — lowered into the spec's `revolt`
    // pair, named for the mechanic the way `stormCount` is.
    permanentYouControlledLeftThisTurn: LOWERED,
    // Landfall, an ability word (CR 207.2c) — lowered into the spec's
    // `landfall` pair, the `revolt` precedent.
    landEnteredUnderYourControlThisTurn: LOWERED,
    companion: LOWERED,
    // CR 400.11a — lowered into the spec's `outsideGame` list.
    outsideGame: LOWERED,
    lastDrawnCardId: LOWERED,
    // CR 121.1 (issue #3240) — the spec CAN express this, but only in the one
    // shape `markLastDrawn` lowers and rebuilds: the single most recently drawn
    // card. Allowlisted here so that shape stops reading as residue; a LONGER
    // tally is still genuinely live-only and is reported by its own check in
    // `reportPlayerStateResidue`, because a blanket allowlist entry would
    // silently swallow "you drew seven cards this turn".
    drawnThisTurn: LOWERED,
    // CR 704.5b (issue #12463) — an EVENT window "since the last time
    // state-based actions were checked". The SBA check closes it before any
    // player gets priority (CR 117.5), but a choice pending inside the
    // resolution that drew from the empty library comes before that check, so
    // it is lowered into the seat's `turnHistory` slice rather than called
    // inert: the rebuilt game must still lose at its next SBA check.
    hasDrawnFromEmpty: LOWERED,
    // CR 601.2i / 202.2 / 205.2b / 702.185c / 702.6a / 700.14 / 400.7 / 700.4
    // (issue #12463) — the per-seat turn-history ledgers, lowered into the
    // spec's `turnHistory` block under their own names and rebuilt from it.
    spellTypesCastThisTurn: LOWERED,
    spellsWarpedThisTurn: LOWERED,
    equipActivationsThisTurn: LOWERED,
    manaSpentOnSpellsThisTurn: LOWERED,
    spellColorsCastThisTurn: LOWERED,
    spellRecordsCastThisTurn: LOWERED,
    // Issue #12471 — a player's hexproof (CR 702.11c) or shroud (CR 702.18a)
    // until end of turn, lowered into the seat's `turnHistory` slice, which a
    // derived half's new turn clears with it.
    keywordsUntilEndOfTurn: LOWERED,
    leftGraveyardThisTurn: LOWERED,
    cardsPutIntoGraveyardThisTurn: LOWERED,
    cardsDiscardedThisTurn: LOWERED,
    nontokenCreaturesToGraveyardThisTurn: LOWERED,
    creaturesDiedUnderControlThisTurn: LOWERED,
    creaturesExiledUnderControlThisTurn: LOWERED,
    sacrificedThisTurn: LOWERED,
    enteredUnderControlThisTurn: LOWERED,
    // CR 113.1b / 611.2a (issue #12835) — `spec.grantedAbilities`, the
    // template's card by name and the duration's player by seat, re-minted
    // `grant-N` handles in order (`seedGrantedAbilities`). A grant whose card
    // has no name the spec places back by refuses by name.
    grantedAbilities: LOWERED,
    skipNextTurn: TURN_STRUCTURE,
    // CR 402.2 — the spec's per-seat `maxHandSizeOverride`.
    maxHandSizeOverride: LOWERED,
};

/** `CardInstanceState`, every key. A key below that is `inexpressible` can
 *  still be rebuild behaviour FOR ONE CARD — the keys its own lowered
 *  animation, copy "except" clause or transform re-writes (`lowerCard`'s
 *  per-card rebuild keys in `scenarioBuilder.ts`) — and is then neither
 *  reported nor refused on that card. */
export const CARD_STATE_DISPOSITIONS: Readonly<
    Record<keyof CardInstanceState, LoweringDisposition>
> = {
    // Structural fields `buildStateFromScenario` itself always sets.
    id: LOWERED,
    card: LOWERED,
    controllerId: LOWERED,
    ownerId: LOWERED,
    zone: LOWERED,
    types: LOWERED,
    subtypes: LOWERED,
    power: LOWERED,
    toughness: LOWERED,
    staticAbilities: LOWERED,
    // ADR 0140 §6 (issue #4120) — a token's cosmetic source printing. Not
    // spec-keyed data and not rules state: a rebuilt token re-derives it from
    // the token catalogue's producer (`placeScenarioTokens`), and the engine
    // never reads it, so losing it changes no rule — only which edition's
    // Token Print the client shows.
    sourcePrintId: inert(
        "a token's cosmetic source printing: the engine never reads it, a rebuilt token re-derives it from the token catalogue's producer"
    ),
    // Lowered explicitly by `lowerCard` below.
    isTapped: LOWERED,
    isToken: LOWERED,
    isSummoningSick: LOWERED,
    counters: LOWERED,
    // CR 602.5 (issue #3448) — lowered by `lowerCard` in EVERY zone, not just
    // on the battlefield: the engine keeps the tally on a card that has left
    // play (it is cleared on re-entry, CR 400.7), so a fetchland in the
    // graveyard legitimately carries the count it spent.
    activationsThisTurn: LOWERED,
    // CR 606.3 — lowered by `lowerCard` into `loyaltyActivations`, every zone.
    loyaltyActivationsThisTurn: LOWERED,
    damageMarked: LOWERED,
    attachedTo: LOWERED,
    attackedDuringLastTurn: LOWERED,
    // CR 106.4 / 603.3 / 502.1 (issue #3451) — the tap-state trio, lowered by
    // `lowerCard` into the `ScenarioCard` keys of the same name and re-stamped
    // by `applyTapState`.
    manaCommitted: LOWERED,
    tapTriggerCommitted: LOWERED,
    startedTurnUntapped: LOWERED,
    // CR 702.33d / 603.4 / 601.2h — the cast facts a permanent kept from its
    // spell, lowered by `lowerCard` into the `ScenarioCard` keys of the same
    // name and re-stamped by `applyCastRecord`. Battlefield facts: off it the
    // engine keeps them as last-known history nothing reads, and clears them
    // before any re-entry (`resetBattlefieldTransientState`, CR 400.7).
    wasKicked: LOWERED,
    kickerPayments: LOWERED,
    unkickedCostPayments: LOWERED,
    notedManaSpentOnCast: LOWERED,
    // CR 106.4 / 605.1a / 605.4 / 122.6 / 701.43b (issue #3451) — the tap's
    // UNDO BOOKKEEPING. Several records, one class: each is written when a source
    // is tapped for mana and consumed by exactly one thing, the reversal of
    // that tap (`untapSourceFromPayment` and the two inline copies of it in
    // `game.ts` — `refundChosenManaOutput`, `refundTapBonusMana`,
    // `restoreManaPaidOnUntap`, `restoreLifePaidOnUntap`, `restoreExertOnUntap`,
    // and the `manaCounterRemoval` counter restore).
    //
    // They are rebuild bookkeeping, not spec-keyed data, and the argument is
    // the untap path's own: each is written once by a tap and read once by that
    // tap's reversal, and a REBUILT position has no tap to reverse. What the
    // reversal gives back is a resource this position never took — the produced
    // mana above all. (The pool itself IS lowered, into the spec's `manaPool`;
    // the conclusion does not move — a captured pool is placed as captured, and
    // the ABSENCE of an undo ledger beside it is what keeps a rebuilt untap from
    // handing back mana no tap in this position ever produced.)
    //
    // Lowering them would therefore make the rebuilt undo strictly WORSE than
    // dropping them, and asymmetrically so: the two pool subtractions clamp at
    // zero (`Math.max(0, …)`), while the life restore, the charge-counter
    // restore and the cost-mana refund are unclamped additions — a rebuilt
    // untap-toggle would MINT life, counters and mana. Absent, the same toggle
    // is a plain untap.
    //
    // What genuinely must survive is not the amount but the IRREVERSIBILITY,
    // and that is `manaCommitted` / `tapTriggerCommitted` three lines up, which
    // ARE lowered. (`chosenMana` has one non-undo reader — `getManaColor`'s
    // colour preference inside `commitLandsForCost`, whose four call sites each
    // filter on `isTapped && !manaCommitted`, i.e. they only ever inspect
    // sources whose mana is still floating in the pool a rebuild does not
    // have.)
    //
    // `exertedThisTap` closes the UNDO half of the exert only: its behavioural
    // half, `skipNextUntap` (CR 701.43a — the permanent that does not untap
    // next untap step), is lowered by its own row (issue #12484).
    //
    // All the rows here — the trio above included — describe BATTLEFIELD
    // facts, and all are cleared on the way back IN
    // (`resetBattlefieldTransientState`, CR 400.7) rather than on the way out,
    // so a card that has since left play can still carry one. The rows are
    // deliberately global anyway: off the battlefield every one of them is dead
    // state — the untap-toggle reads a battlefield source, `commitLandsForCost`
    // walks the battlefield, and an "if ~ started the turn untapped" upkeep
    // trigger needs its source on the battlefield to fire at all — so lowering
    // them in a graveyard or a hand would stage noise, not fidelity. This is
    // the one place the trio differs from `activationsThisTurn` three rows up,
    // which IS lowered in every zone precisely because a departed card's tally
    // is still read (CR 602.5).
    chosenMana: inert(
        "tap undo bookkeeping: read only by the reversal of a tap the rebuilt position never made"
    ),
    chosenManaGrant: inert(
        "tap undo bookkeeping: read only by the reversal of a tap the rebuilt position never made"
    ),
    tapBonusMana: inert(
        "tap undo bookkeeping: read only by the reversal of a tap the rebuilt position never made"
    ),
    manaPaidThisTap: inert(
        "tap undo bookkeeping: read only by the reversal of a tap the rebuilt position never made"
    ),
    lifePaidThisTap: inert(
        "tap undo bookkeeping: read only by the reversal of a tap the rebuilt position never made"
    ),
    exertedThisTap: inert(
        "tap undo bookkeeping: read only by the reversal of a tap the rebuilt position never made"
    ),
    // Exhaust (CR 702.177a) — same class: undo bookkeeping only.
    exhaustedThisTap: inert(
        "tap undo bookkeeping: read only by the reversal of a tap the rebuilt position never made"
    ),
    manaCounterRemoval: inert(
        "tap undo bookkeeping: read only by the reversal of a tap the rebuilt position never made"
    ),
    // CR 508.1k / 509.1g / 506.4 (issue #3458) — the four combat flags.
    // `isAttacking` / `isBlocking` are rebuild BEHAVIOUR: the builder seeds
    // them through `markAttacking` / `markDeclaredBlockers` from
    // `spec.combat`'s own declaration, never from a card entry.
    // `hasAttackedThisTurn` / `hasBlockedThisTurn` are spec-keyed data, lowered
    // by `lowerCombat` into `combat.attackedThisTurn` / `blockedThisTurn`
    // (they outlive the combat object, so they are named rather than derived).
    isAttacking: LOWERED,
    isBlocking: LOWERED,
    hasAttackedThisTurn: LOWERED,
    hasBlockedThisTurn: LOWERED,
    faceDown: LOWERED,
    // Rebuild BEHAVIOUR: `buildStateFromScenario` restamps it by calling
    // `turnFaceDown` for a `faceDown` entry (issue #2904), so it is never
    // spec-keyed data and never dropped.
    faceDownBy: LOWERED,
    faceDownOf: LOWERED,
    copiedFrom: LOWERED,
    preCopyImagePrintId: inert(
        "a cosmetic print pin held aside under a copy: no rule reads it"
    ),
    castableFromExileBy: LOWERED,
    castableFromExileUntilTurn: LOWERED,
    // CR 716.3d — lowered into the `adventured` spec field.
    castFromExileNotAsAdventure: LOWERED,
    // CR 702.185a/b (issue #1268) — the Warp trio: the cast-instance marker on
    // a permanent still awaiting its end step, the "warped card in exile"
    // referent, and the grant's LOWER turn bound. Spec-keyed state like the
    // three exile-grant keys around them, not continuous-effect residue.
    castableFromExileFromTurn: LOWERED,
    castableFromExileFromOwnTurn: LOWERED,
    warped: LOWERED,
    warpExiledOnTurn: LOWERED,
    // CR 702.88a / 702.35a (issue #9875) — the "awaiting its reflexive
    // cast-trigger" flags, lowered into the spec fields of the same name.
    reboundExiled: LOWERED,
    madnessExiled: LOWERED,
    castableFromExileIncludesLand: LOWERED,
    // Rebuild behaviour, not spec-keyed data: `beginApplyingStaticEffects`
    // (CR 611.2) re-derives every CONTINUOUS grant/strip from a
    // still-present battlefield source on every load, exactly as the
    // original build did — see `reportCharacteristicDrift`'s doc.
    // `reportCardResidue` below still catches the one shape that ISN'T
    // re-derived: a `duration`-scoped (temporary) grant.
    enteredOnTurn: LOWERED,
    chosenPlayerId: LOWERED,
    // CR 613.7 (issue #14687) — the stamp is minted afresh; its place among the
    // board's others is `ScenarioCard.timestamps`, written where the rebuild
    // would mint another order (`gre/scenarioTimestamps.ts`).
    staticSeq: LOWERED,
    // CR 611.2a / 611.3a — an `auraId` row is re-derived from its source on
    // the battlefield; a row with neither `auraId` nor `duration` was written
    // by a resolving ability and is `ScenarioCard.overlays.abilityGrants`
    // (`lowerAbilityGrants`, refused by name when it cannot be said); a
    // `duration` row is reported dropped (`reportTemporaryGrantResidue`).
    grantedActivatedAbilities: LOWERED,
    grantedTriggeredAbilities: LOWERED,
    abilitiesSuppressedBy: LOWERED,
    // Same class, PRD #2064 S3: `baseStaticAbilities` is the pre-layer-6
    // keyword multiset and `abilityLossHolds` the resolving-ability ledger.
    // The base is re-captured from the reloaded `staticAbilities` at the first
    // `syncLayer6`, so it is rebuild behaviour, never spec-keyed data. The
    // ledger is `ScenarioCard.overlays.abilityLosses`, refused by name in
    // `lowerOverlayRefs` when its source cannot be said.
    baseStaticAbilities: LOWERED,
    abilityLossHolds: LOWERED,
    // Same class again, PRD #2064 S4, for layers 2-5: `baseControllerId`,
    // `baseTypes` and `baseSubtypes` are the pre-layer bases, re-captured from
    // the reloaded `controllerId` / `types` / `subtypes` at the first
    // `syncLayers2to5`; `printedSubtypes` is now that base's derived twin, kept
    // only for the pre-split consult sites. All four are rebuild behaviour, not
    // spec-keyed data. The layer-2-to-5 LEDGERS are deliberately NOT here —
    // `textChangeHolds`, `typeLineHolds`, `subtypeAddHolds` and
    // `supertypeHolds` hold effects nothing on the board can re-derive, so a
    // spec that drops one has genuinely dropped state and the generic scan
    // must keep reporting it.
    baseControllerId: LOWERED,
    baseTypes: LOWERED,
    baseSubtypes: LOWERED,
    // Privacy field — never present on a real read (`slimCard` deletes it
    // even in the full debug projection); read separately (raw states only)
    // to derive `faceDownExile`.
    knownTo: LOWERED,
    libraryPositionKnownTo: inert(
        "a library position's knowledge; the library is not lowered (`PLAYER_STATE_DISPOSITIONS.library`), and a card in any other zone carries none"
    ),
    // CR 614.12a / 608.2h — `ScenarioCard.cardChoices`, in every zone the
    // engine leaves them on the card: the name, creature or land types and
    // mode chosen as it entered, the combat pile a divider put it in, and the
    // rows its abilities captured (each slot by its binding's family; a row
    // naming what the spec cannot place still refuses, by name).
    chosenModeId: LOWERED,
    chosenName: LOWERED,
    // CR 120.3 / 702.2b (issue #12465) — `ScenarioCard.history`, in every
    // zone the engine leaves them on the card: the end-step "if it dealt
    // damage to an opponent this turn" flag, and the deathtouch marker the
    // CR 704.5h state-based action reads.
    dealtDamageToOpponentThisTurn: LOWERED,
    dealtDeathtouchDamage: LOWERED,
    regenerationShields: DAMAGE_SHIELDS,
    // CR 120.1 (issue #12465) — the two lists of OTHER objects' instance ids,
    // lowered into `ScenarioCard.history` as zone references and resolved to
    // the rebuilt ids once the board is placed. An id naming an object the
    // spec cannot place is a `dropped` line of its own.
    damagedBySources: LOWERED,
    damagedPermanentsThisGame: LOWERED,
    // CR 303.4 / 613.1b / 108.3 (issue #12835) — `ScenarioCard.overlays`'
    // `enchantRestriction` and `control`, each naming another object as a
    // zone reference resolved on the finished board (`seedOverlayRefs`): the
    // granted enchant clause's host, and the control ledger's sources with
    // the card's owner and layer-2 base. A shape the spec cannot carry
    // refuses by name (`lowerOverlayRefs`).
    grantedEnchantRestriction: LOWERED,
    controlChanges: LOWERED,
    // CR 611.1 (issues #3459, #12715) — `ScenarioCard.animated`, the
    // animate CALL re-executed on the rebuild (`lowerAnimation`). Its two
    // shapes the spec cannot carry refuse by name: a record that cannot say
    // what P/T it set, and a record off the battlefield, which CR 400.7 ended
    // with the object (`removePermanentTo` reverts it on every departure).
    animation: LOWERED,
    // CR 205.1a / 305.7 (issue #12830) — the two subtype SETS, lowered into
    // `ScenarioCard.overlays.subtypeSets` in timestamp order and re-minted
    // above the board's sources (`seedSubtypeSets`). A row with no stamp or
    // no recorded value refuses by name (`lowerSubtypeSets`).
    temporarySubtypeChange: LOWERED,
    // CR 205.1a / 611.2c — present only on a card parked in `stagedEntries`
    // (held off every zone, so no lowered card ever carries it): the entry
    // funnel consumes it as the card enters, and every branch that does not
    // enter drops it (`discardEntryTypeLine`). Its window is that family's.
    entersAsTypeLine: MID_FLIGHT_WINDOWS,
    // CR 205.1b / 613.4b — the additive twin of `entersAsTypeLine`, with the
    // same lifetime: stamped and consumed inside one entry, or carried on a
    // card parked in `stagedEntries`, which refuses the position whole.
    entryAdditions: inert(
        "an entry stamp consumed within the resolution that writes it; it outlives that only on a card an EFFECT parked in stagedEntries, a shape that field refuses by name (only a played land's park is lowered, and no play stamps it)"
    ),
    indefiniteSubtypeSet: LOWERED,
    // CR 611.2b (issue #12835) — `ScenarioCard.overlays.sourceTappedPT`,
    // each mod's source a zone reference (`seedOverlayRefs`).
    sourceTappedPTMods: LOWERED,
    untapLockedBy: TURN_STRUCTURE,
    skipNextUntap: TURN_STRUCTURE,
    returnToHandAtUntapOf: ZONE_CHANGE_RIDERS,
    canAttackDespiteDefenderThisTurn: COMBAT_RULES,
    // CR 717.2b / 701.37b / 702.171b (issue #12471) — the level and the two
    // designations, lowered into `ScenarioCard.overlays`; a new turn clears
    // `saddled` from a derived half (`clearTurnScopedOverlays`).
    classLevel: LOWERED,
    monstrous: LOWERED,
    // CR 701.54b — `ScenarioCard.overlays.ringBearer`.
    ringBearerOf: LOWERED,
    saddled: LOWERED,
    // CR 720.3b (issue #14349) — the solved designation, lowered the same way.
    solved: LOWERED,
    // CR 608.2h / 603.10a — `ScenarioCard.countersAtLeave`, any zone.
    countersAtLeave: LOWERED,
    // CR 603.10a (issue #12466) — `ScenarioCard.zoneChange`, any zone.
    keywordsAtLeave: LOWERED,
    abilitiesAtLeave: ZONE_CHANGE_RIDERS,
    capturedBindings: LOWERED,
    // CR 704.5k (issue #12830) — rebuild behaviour: a stable board holds at
    // most one world permanent, and `buildStateFromScenario` stamps it afresh
    // (`stampWorldPermanents`, the world rule's own stamp). Off the
    // battlefield it never survives: `removePermanentTo` deletes it on every
    // departure.
    worldSeq: LOWERED,
    // CR 613.7d (issue #12471) — rebuild behaviour, the graveyard twin of
    // `staticSeq`: `buildStateFromScenario` calls `stampGraveyardStaticSources`
    // over the placed graveyards, which mints the stamp afresh exactly as the
    // card's arrival there did, in the order `ScenarioCard.timestamps` ranks.
    zoneStaticSeq: LOWERED,
    // CR 702.177a / 603.2 / 603.2h (issue #12465) — `ScenarioCard.history`,
    // keyed by ability id (a definition's, which the rebuild keeps): a spent
    // exhaust ability, a capped trigger's tally, a once-each-turn action.
    exhaustedAbilities: LOWERED,
    triggersThisTurn: LOWERED,
    actionsTakenThisTurn: LOWERED,
    // CR 603.4 — the same history block: the triggers that added mana.
    manaAddedByAbilitiesThisTurn: LOWERED,
    // CR 614.1a (issue #12466) — `ScenarioCard.zoneChange`: the two
    // exile-instead replacements, the turn's and the object's.
    exileOnDeath: LOWERED,
    damageLockThisTurn: DAMAGE_SHIELDS,
    exileOnLeave: LOWERED,
    cantBeRegeneratedThisTurn: DAMAGE_SHIELDS,
    mustAttackThisTurn: COMBAT_RULES,
    grantedAttackRequirements: COMBAT_RULES,
    // CR 613.1d / 613.1e (issue #12830) — layer 4-5 DERIVED
    // OUTPUT, rebuild behaviour: `syncLayers2to5` re-derives every row from
    // its producer — a board source declaring a layer 2-5 static, the card's
    // own lowered ledgers, a lowered registry entry, the lowered colour
    // ledger. A row whose producer does not come back refuses by name
    // (`reportDerivedLayerOutput` in `scenarioBuilder.ts`).
    grantedColors: LOWERED,
    colorSet: LOWERED,
    grantedSupertypes: LOWERED,
    removedSupertypes: LOWERED,
    // CR 612.2 / 205.1a / 205.1b / 205.4a (issues #12471, #12715) — the
    // layer 3-4 ledgers, each lowered into `ScenarioCard.overlays`
    // (`textChanges`, `typeLineSets`, `subtypeAdds`, `supertypeChanges`) in
    // timestamp order; the rebuild re-mints the stamps above the board's
    // sources (`seedOverlayLedgers`).
    textChangeHolds: LOWERED,
    typeLineHolds: LOWERED,
    subtypeAddHolds: LOWERED,
    supertypeHolds: LOWERED,
    adventureOf: COPY_AND_FACE_OVERLAYS,
    splitHalfOf: COPY_AND_FACE_OVERLAYS,
    transformed: COPY_AND_FACE_OVERLAYS,
    transformedFrom: COPY_AND_FACE_OVERLAYS,
    meldedFrom: COPY_AND_FACE_OVERLAYS,
    meldGroupId: COPY_AND_FACE_OVERLAYS,
    transformedAtDelayedSeq: COPY_AND_FACE_OVERLAYS,
    transformCount: COPY_AND_FACE_OVERLAYS,
    pileLabel: LOWERED,
    canBlockAdditional: COMBAT_RULES,
    mustBlockAllThisTurn: COMBAT_RULES,
    mustBlockAttackersThisTurn: COMBAT_RULES,
    mustBlockAttackersThisCombat: COMBAT_RULES,
    cantBlockThisTurn: COMBAT_RULES,
    cantAttackThisTurn: COMBAT_RULES,
    cantBeBlockedThisTurn: COMBAT_RULES,
    cantBeBlockedBySubtypesThisTurn: COMBAT_RULES,
    cantBeBlockedExceptByThisTurn: COMBAT_RULES,
    chosenSubtypes: LOWERED,
    // CR 105.3 / 613.1e (issue #12830) — the layer-5 colour ledger, lowered
    // into `ScenarioCard.overlays.colorSets` in timestamp order, or restated
    // by the lowered animation or copy that wrote it; a ledger the spec
    // cannot carry refuses by name (`lowerColorLedger`).
    colorOverride: LOWERED,
    colorOverrideSeq: LOWERED,
    // CR 707.9b — the one writer is a copy's "except it has no mana cost"
    // (`applyCopy`), and the rebuild re-writes it beside that lowered
    // "except" clause (`copyExceptRebuildKeys`): it rides the copy family's
    // window.
    manaCostOverride: COPY_AND_FACE_OVERLAYS,
    imagePrintId: inert("a cosmetic print pin: no rule reads it"),
    temporaryColorOverrides: LOWERED,
    copyExcept: COPY_AND_FACE_OVERLAYS,
    copyOptions: COPY_AND_FACE_OVERLAYS,
    fullTextAnchor: COPY_AND_FACE_OVERLAYS,
    timedCopyEffects: COPY_AND_FACE_OVERLAYS,
    // CR 607.1 / 603.10a (issue #12475) — `ScenarioCard.zoneChange`: the
    // token's link to its creator and the creator's to its token, each a zone
    // reference resolved to the rebuilt id once the board is placed.
    createdBy: LOWERED,
    linkedTokenId: LOWERED,
    notedMana: COST_AND_MANA_MODIFIERS,
    castFromExileManaSubstitution: CAST_PERMISSIONS,
    castFromExileCostIncrease: CAST_PERMISSIONS,
    castFromExileAlternativeCost: CAST_PERMISSIONS,
    castableFromExileCondition: CAST_PERMISSIONS,
    castableFromExileUntilOwnTurn: CAST_PERMISSIONS,
    castableFromExileUntilOwnUpkeep: CAST_PERMISSIONS,
    plottedOnTurn: CAST_PERMISSIONS,
    foretold: CAST_PERMISSIONS,
    foretoldOnTurn: CAST_PERMISSIONS,
    grantedForetellCost: CAST_PERMISSIONS,
    castFromExileWithoutPayingManaCost: CAST_PERMISSIONS,
    prepared: CAST_PERMISSIONS,
    preparedCopyOf: COPY_AND_FACE_OVERLAYS,
    castableFromGraveyardBy: CAST_PERMISSIONS,
    castableFromGraveyardUntilTurn: CAST_PERMISSIONS,
    castableFromGraveyardIncludesLand: CAST_PERMISSIONS,
    castFromGraveyardWithoutPayingManaCost: CAST_PERMISSIONS,
    castFromGraveyardExilesOnResolve: CAST_PERMISSIONS,
    // CR 608.2n / 701.6a — `ScenarioCard.castSpellInGraveyard`, read by the
    // evaluator's mana-development term (a cast spell stays on its caster's
    // curve): lowered in every zone the card carries it.
    castSpellInGraveyard: LOWERED,
    // CR 400.7 — `ScenarioCard.putIntoGraveyardThisTurn`, read by a target
    // filter: lowered, never inert.
    putIntoGraveyardThisTurn: LOWERED,
    // CR 702.187b/c — `ScenarioCard.castPermission.discardedOnTurn`, mayhem's
    // discard memory: it adds a graveyard cast or land play.
    discardedOnTurn: CAST_PERMISSIONS,
    // CR 607.2a (issue #12466) — `ScenarioCard.zoneChange.exiledBy`, the
    // source lowered as a zone reference and resolved to the rebuilt id once
    // the board is placed. A source the spec cannot place is a `dropped` line.
    exiledBySourceId: LOWERED,
    encodedOn: ZONE_CHANGE_RIDERS,
    castCopyOfCard: COPY_AND_FACE_OVERLAYS,
    grantedFlashback: CAST_PERMISSIONS,
    // CR 702.74a — `ScenarioCard.evoked`: the evoke sacrifice trigger's
    // condition reads it on the permanent, and every trigger it puts on the
    // stack spreads it.
    evoked: LOWERED,
    enterAttackingTarget: CAST_ROUTE,
    // CR 400.7d / 107.3m — the cast-route facts, lowered verbatim into
    // `ScenarioCard.castRoute` in every zone the card carries them (one
    // table, `SCENARIO_CAST_ROUTE_FIELDS`).
    castOffSorceryTiming: LOWERED,
    chosenXOnCast: LOWERED,
    overloaded: LOWERED,
    dashed: LOWERED,
    impended: LOWERED,
    escaped: LOWERED,
    echoPending: LOWERED,
    madnessTriggerPending: LOWERED,
    castDeclinedExileRoute: LOWERED,
    castUnderGraveyardPermission: LOWERED,
    acceptedEntryCounters: LOWERED,
    declinedEntryKeywords: LOWERED,
    entryGrantRiders: LOWERED,
    entryCounterRiders: LOWERED,
    bestowed: CAST_ROUTE,
};

/** The combat object (`GameState.combat`), every key. Read by
 *  `reportCombatResidue`; a pending key present refuses `combat-not-captured`. */
export const COMBAT_STATE_DISPOSITIONS: Readonly<
    Record<keyof NonNullable<GameState["combat"]>, LoweringDisposition>
> = {
    attackerIds: LOWERED,
    confirmed: LOWERED,
    blockerAssignments: LOWERED,
    blockersConfirmed: LOWERED,
    // CR 509.1h — rebuild behaviour: `recordBlockedAttackers` re-derives it
    // from the assignments; a record they do not account for refuses by name.
    blockedAttackerIds: LOWERED,
    // CR 508.1b — rebuild behaviour (`stampAttackedPlayers`), checked against
    // the live record by `lowerCombat`.
    attackedPlayerIds: LOWERED,
    // CR 508.1b — lowered entry by entry as `combat.attackTargets`; an entry
    // the spec cannot name is reported by `lowerCombat` itself.
    attackTargets: LOWERED,
    // CR 506.4 (issue #10120) — lowered slot by slot as `combat.departed`. An
    // entry whose tombstone sits in no attacker slot and keys no assignment
    // answers nothing (`getAttackTarget` checks the slot, `combatPartnerIds`
    // the assignments), so one the slots do not account for is not a loss.
    departedCombatants: LOWERED,
    // CR 508.1g / 701.43a / 702.154a (issue #12964) — the exert and enlist
    // costs chosen, lowered as `combat.exerted` / `combat.enlists` by attacker
    // slot (`lowerOpenCombatFacts`). Once the declaration is confirmed they
    // are paid, and an entry whose creature has left is no loss.
    exertedIds: LOWERED,
    enlists: LOWERED,
    // CR 509.1a — `combat.pendingBlocker`, by name on the defending side.
    pendingBlockerId: LOWERED,
    // CR 508.1g / 508.1h — `combat.attackTax`: the owed cost is rebuild
    // behaviour (the engine's own charge, checked against the live one by
    // `lowerAttackTax`); the sources tapped and lands picked are carried.
    pendingAttackSacrifice: LOWERED,
    pendingAttackManaTax: LOWERED,
    // CR 702.22c — `combat.bands`, as lists of attacker slots; the opaque
    // `bandId` is re-minted from the rebuilt members (`bandIdFor`).
    bands: LOWERED,
    // CR 510.1 / 702.22j — `combat.damage`, lowered while the assignment
    // window is OPEN (`damageConfirmed === false`); once the damage is dealt
    // every reader ignores the four and the next damage step rewrites them.
    damageAssignments: LOWERED,
    damageConfirmed: LOWERED,
    damageAssignerIds: LOWERED,
    damageAssignmentConfirmedBy: LOWERED,
};

/** The kinds of object `spec.stack` declares. */
export type StackEntryKind = ScenarioStackItem["kind"];

/** Which kinds of stack object carry a lowered key: `true` always, or the
 *  condition `lowerStack` checks itself before it accepts the key. A kind not
 *  named refuses on the key. */
export type StackCarriers = Readonly<
    Partial<Record<StackEntryKind, true | string>>
>;

export type StackItemDisposition =
    | { readonly kind: "lowered"; readonly on: StackCarriers }
    | NotLowered;

function loweredOn(on: StackCarriers): StackItemDisposition {
    return { kind: "lowered", on };
}
/** What any declared object carries. */
const ON_EVERY_OBJECT = loweredOn({
    spell: true,
    ability: true,
    trigger: true,
    keywordTrigger: true,
});
/** The announcement: a keyword trigger makes none. */
const ON_ANNOUNCED = loweredOn({ spell: true, ability: true, trigger: true });
const ON_SPELL = loweredOn({ spell: true });
const ON_TRIGGER = loweredOn({ trigger: true });
/** The marker naming an engine-owned keyword trigger's subject; the rebuild
 *  accepts only the one its keyword writes (`KEYWORD_TRIGGER_MARKER`). */
const ON_KEYWORD_TRIGGER = loweredOn({
    keywordTrigger: "the marker of the trigger's own keyword",
});

/** The `CardInstanceState` keys a stack object carries as its OWN facts. Any
 *  other card key is, on an ability or a trigger, a clone of its source, judged
 *  by `CARD_STATE_DISPOSITIONS`; on a spell it has no entry, and refuses. */
export type StackOwnCardKey =
    | "id"
    | "card"
    | "types"
    | "subtypes"
    | "power"
    | "toughness"
    | "staticAbilities"
    | "controllerId"
    | "ownerId"
    | "zone"
    | "isTapped"
    | "isSummoningSick"
    | "isToken"
    | "baseStaticAbilities"
    | "baseControllerId"
    | "baseTypes"
    | "baseSubtypes"
    | "staticSeq"
    | "castOffSorceryTiming"
    | "kickerPayments"
    | "unkickedCostPayments"
    | "grantedFlashback"
    | Extract<
          ScenarioCastModeFlag | ScenarioSpellDepartureFlag,
          keyof CardInstanceState
      >;

/**
 * The stack object (`StackItem`): every key it adds to `CardInstanceState`,
 * and the card keys it carries as its own. Read by `lowerStack`'s residue scan;
 * a key present on a kind that does not carry it refuses `stack-not-lowerable`,
 * naming the item and the key: a stack described approximately would be worse
 * than no stack at all, since a kicked spell, a copy and a storm trigger all
 * render identically under a name-and-seat fingerprint.
 */
export const STACK_ITEM_DISPOSITIONS: Readonly<
    Record<
        Exclude<keyof StackItem, keyof CardInstanceState> | StackOwnCardKey,
        StackItemDisposition
    >
> = {
    // Structural: rebuilt from the card definition (a spell) or cloned from
    // the source (an ability, a trigger).
    id: ON_EVERY_OBJECT,
    card: ON_EVERY_OBJECT,
    types: ON_EVERY_OBJECT,
    subtypes: ON_EVERY_OBJECT,
    staticAbilities: ON_EVERY_OBJECT,
    controllerId: ON_EVERY_OBJECT,
    // CR 400.3 / 601.2 — the rebuild writes the CASTER into both, because the
    // spec has one `controller` field. Safe only while the two cannot disagree
    // in this engine: `removeFromZone` stamps `controllerId` with the caster,
    // and the one path where another player decides for a cast (Word of
    // Command, `gre/state.ts`) still has the card's owner cast it, recording
    // the deciding player in `actingPlayerId` (lowered as `actingPlayer`). A
    // future cross-owner cast would rebuild the spell into the wrong owner's
    // graveyard with nothing reporting it — give the spec an `owner` field
    // then, do not widen here.
    ownerId: ON_EVERY_OBJECT,
    zone: ON_EVERY_OBJECT,
    isTapped: ON_EVERY_OBJECT,
    power: ON_ANNOUNCED,
    toughness: ON_ANNOUNCED,
    isSummoningSick: ON_ANNOUNCED,
    isToken: ON_ANNOUNCED,
    // Layer bookkeeping, re-captured on load exactly as the same card keys.
    baseStaticAbilities: ON_EVERY_OBJECT,
    baseControllerId: ON_EVERY_OBJECT,
    baseTypes: ON_EVERY_OBJECT,
    baseSubtypes: ON_EVERY_OBJECT,
    staticSeq: ON_EVERY_OBJECT,
    // CR 701.27g (issue #3537) — the put-onto-the-stack transform stamp,
    // re-stamped by `buildActivatedAbilityStackItem` from the REBUILT source.
    stackTransformStamp: ON_ANNOUNCED,
    // The announcement (CR 601.2 / 602.2b).
    castById: ON_EVERY_OBJECT,
    targets: ON_ANNOUNCED,
    chosenX: ON_ANNOUNCED,
    abilityId: ON_ANNOUNCED,
    castOffSorceryTiming: ON_ANNOUNCED,
    // CR 700.2a / 700.2b — the modes chosen as the object was put on the
    // stack, and each mode instance's span of `targets`.
    chosenModeIds: ON_ANNOUNCED,
    modeTargetCounts: ON_ANNOUNCED,
    // CR 601.2h / 602.2b — the mana spent to pay the cost.
    notedManaSpent: ON_ANNOUNCED,
    // CR 702.40a — display only.
    spellsCastBefore: inert(
        "the cast-time copy of `GameState.spellsCastThisTurn` the preview shows next to Storm: no engine reader, and the live tally it copies is lowered (`stormCount`)"
    ),
    // CR 608.2 (issue #5525) — the resolution checkpoint of the TOP object,
    // lowered answer by answer as `resolution` and refused by name anywhere
    // else. `abilityResolutionRecorded` is not a fact of its own: the rebuild
    // re-derives it from the checkpoint, and `lowerStack` refuses one that
    // does not match.
    resolutionStep: ON_ANNOUNCED,
    collectedChoices: ON_ANNOUNCED,
    abilityResolutionRecorded: ON_ANNOUNCED,
    // CR 601.2a / 601.2b — a spell's Cast Provenance and the flag-shaped cast
    // modes its commit stamped. An ability or a trigger is not cast.
    castFromZone: ON_SPELL,
    originalCasterId: ON_SPELL,
    evoked: ON_SPELL,
    dashed: ON_SPELL,
    warped: ON_SPELL,
    impended: ON_SPELL,
    overloaded: ON_SPELL,
    // CR 702.34a / 702.133a / 614.1a — the stack-departure records.
    exileAnyTimeLeavesStack: ON_SPELL,
    exileOnResolve: ON_SPELL,
    castSpellInGraveyard: ON_SPELL,
    // CR 702.33 / 702.33d — the Kicker payment records. An ability or a
    // trigger carries its SOURCE's instead, a clone key.
    kickerPayments: ON_SPELL,
    unkickedCostPayments: ON_SPELL,
    // CR 702.34a — the flashback cost an effect gave the card, lowered
    // verbatim.
    grantedFlashback: ON_SPELL,
    // CR 702.143c — the spell was a foretold card before it was cast.
    foretold: ON_SPELL,
    // The cast riders the commit stamps and the resolution reads:
    // CR 702.27a buyback, CR 702.88a rebound, CR 106.6 the two mana riders,
    // CR 702.62a suspend's haste, CR 601.2h the restricted X still owed,
    // CR 702.47c the spliced text, CR 601.2d the announced division.
    buybackPaid: ON_SPELL,
    reboundFromHand: ON_SPELL,
    dynamicCantBeCountered: ON_SPELL,
    dynamicHasteFromMana: ON_SPELL,
    hasteWhileControlledBy: ON_SPELL,
    restrictedXManaOwed: ON_SPELL,
    splicedCardIds: ON_SPELL,
    targetAmounts: ON_SPELL,
    // CR 608.2 / ADR 0037 — the player who answers the resolution's choices
    // when it is not the caster (Word of Command): the caster still owns and
    // controls the spell.
    actingPlayerId: ON_SPELL,
    // CR 607.2q / 118.8 — the cost-payment record.
    castExiledCardIds: ON_SPELL,
    additionalSacrificeSnapshot: loweredOn({
        spell: true,
        ability: true,
        trigger:
            "spread from a permanent, not from the spell of a cast trigger (`snapshotRidesTrigger`)",
    }),
    // CR 602.2b — the permanent an activation tapped.
    costTapped: loweredOn({ ability: true }),
    // CR 603.2 (issue #3516) — the ability's id, its source (CR 113.7a) and
    // the event it fired on.
    triggeredAbilityId: ON_TRIGGER,
    triggerSourceId: ON_TRIGGER,
    triggerEvent: ON_TRIGGER,
    // CR 608.2h — a departed source's last known information.
    sourceLki: loweredOn({
        ability: "its source left the battlefield",
        trigger: "its source left the battlefield",
    }),
    sourceLkiPower: loweredOn({
        ability: "its source left the battlefield",
        trigger: "its source left the battlefield",
    }),
    // CR 702.88a / 702.35a / 702.185a (issue #9875).
    reboundTrigger: ON_KEYWORD_TRIGGER,
    madnessTrigger: ON_KEYWORD_TRIGGER,
    warpTrigger: ON_KEYWORD_TRIGGER,

    isCopy: STACK_OBJECT_FACTS,
    castCopySnapshot: STACK_OBJECT_FACTS,
    castCopiesRemaining: STACK_OBJECT_FACTS,
    castCopyCountReadOnResolution: STACK_OBJECT_FACTS,
    delayedTriggerId: STACK_OBJECT_FACTS,
    delayedPayload: STACK_OBJECT_FACTS,
    delayedEffects: STACK_OBJECT_FACTS,
    delayedOracleText: STACK_OBJECT_FACTS,
    delayedOrigin: STACK_OBJECT_FACTS,
    reflexiveTrigger: STACK_OBJECT_FACTS,
    inlineTargetRequirement: STACK_OBJECT_FACTS,
    emblemSourceId: STACK_OBJECT_FACTS,
    designationId: STACK_OBJECT_FACTS,
    grantedSourceCardId: STACK_OBJECT_FACTS,
    grantedAbilityOrigin: STACK_OBJECT_FACTS,
    // CR 603.3b — one entry carries one event, so a batch refuses.
    triggerEventBatch: STACK_OBJECT_FACTS,
    monarchCrowningsAtTrigger: STACK_OBJECT_FACTS,
    illegalTargetSlots: STACK_OBJECT_FACTS,
    massRiderTargets: STACK_OBJECT_FACTS,
    exileOnResolveCounters: STACK_OBJECT_FACTS,
    shuffleIntoLibraryOnResolve: STACK_OBJECT_FACTS,
    leftStackDuringResolution: STACK_OBJECT_FACTS,
};

/** The wire-projection-only addition a PROJECTED client state
 *  (`FullGameState`) carries when the caller bridges one in instead of a raw
 *  engine `GameState` — never real engine state, so never "dropped". */
export const GAME_STATE_WIRE_ONLY_KEYS: readonly string[] = ["seq"];

/** `FullPlayer` (`gameProjections.ts`) adds these while a search / peek /
 *  reveal choice is live — never real engine state. */
export const PLAYER_STATE_WIRE_ONLY_KEYS: readonly string[] = [
    "librarySearch",
    "libraryPeek",
    "revealedHand",
    "outsideGamePeek",
];

/** Every key a projected card can carry that is not a `CardInstanceState`
 *  field, in any zone. Read off the projection's own types, so a key added
 *  there and not below reds `tsc`. */
type KeysOfUnion<T> = T extends unknown ? keyof T : never;
type CardWireOnlyKey = Exclude<
    KeysOfUnion<
        | SlimBattlefieldCard
        | SlimHandCard
        | SlimExileCard
        | SlimGraveyardCard
        | SlimLibraryCard
    >,
    keyof CardInstanceState
>;

/** Total over the projection's own additions: a missing one used to be read as
 *  state the spec cannot carry, and refused the quiz (`unaffordableAbilityIds`
 *  on every board holding an ability its controller could not pay for). All of
 *  them are derived per projection, so the rebuilt board derives them again. */
const CARD_STATE_WIRE_ONLY: Readonly<Record<CardWireOnlyKey, true>> = {
    // Derived characteristics `gre/wireCharacteristics.ts` materialises onto
    // the projected card (ADR 0082 decision 4, PRD #2064 S6b-part-2).
    grantedStaticAbilities: true,
    removedKeywords: true,
    textChanges: true,
    grantedTypes: true,
    suppressedTypes: true,
    grantedSubtypes: true,
    grantedSubtypesAdd: true,
    printedSubtypes: true,
    temporaryPTMods: true,
    // Affordances and labels computed for the viewer.
    legalActions: true,
    unaffordableAbilityIds: true,
    mustAttack: true,
    canTurnFaceUp: true,
    unlockableHalves: true,
    canPlot: true,
    canForetell: true,
    canSuspend: true,
    suspended: true,
    knownCardId: true,
    seenByOpponent: true,
    phyrexianOptions: true,
    flashSurchargeRequired: true,
    printedCostCastUnavailable: true,
    exiledByPermanentId: true,
    exileCastRouteChoice: true,
    linkedExilePlayBy: true,
    castManaCostReplaced: true,
    castManaCostReplacementDeclinable: true,
    castKind: true,
    ownAlternativeCostsClosed: true,
    castOptionsRefused: true,
    castOptionsOwnPermission: true,
    castCostsForage: true,
    castAdditionalLife: true,
    castPermissionChoice: true,
    flashbackExileMaxX: true,
};

/** Keys a projected card carries that are not `CardInstanceState` fields. */
export const CARD_STATE_WIRE_ONLY_KEYS: readonly string[] =
    Object.keys(CARD_STATE_WIRE_ONLY);

/** Keys a projected stack object carries that are not `StackItem` fields. */
export const STACK_ITEM_WIRE_ONLY_KEYS: readonly string[] = ["printedSubtypes"];

/** The keys a table's position is captured on: lowered + inert, plus the
 *  type's wire-only tail. Everything else present is not captured. */
export function capturedKeys(
    table: Readonly<Record<string, LoweringDisposition>>,
    wireOnly: readonly string[]
): Set<string> {
    const out = new Set<string>(wireOnly);
    const rows = Object.entries(table);
    for (let i = 0; i < rows.length; i++) {
        if (rows[i][1].kind !== "inexpressible") out.add(rows[i][0]);
    }
    return out;
}

/** The inexpressible keys a position is judged on anyway (`judgedAnyway`):
 *  never refused, and reported by their own `dropped` line. */
export function judgedAnywayKeys(
    table: Readonly<Record<string, LoweringDisposition>>
): Set<string> {
    const out = new Set<string>();
    const rows = Object.entries(table);
    for (let i = 0; i < rows.length; i++) {
        const [key, disposition] = rows[i];
        if (
            disposition.kind === "inexpressible" &&
            "outOfScope" in disposition &&
            disposition.judgedAnyway !== undefined
        ) {
            out.add(key);
        }
    }
    return out;
}

export const CARD_STATE_ALLOWLIST: ReadonlySet<string> = capturedKeys(
    CARD_STATE_DISPOSITIONS,
    CARD_STATE_WIRE_ONLY_KEYS
);
export const PLAYER_STATE_ALLOWLIST: ReadonlySet<string> = capturedKeys(
    PLAYER_STATE_DISPOSITIONS,
    PLAYER_STATE_WIRE_ONLY_KEYS
);
export const GAME_STATE_ALLOWLIST: ReadonlySet<string> = capturedKeys(
    GAME_STATE_DISPOSITIONS,
    GAME_STATE_WIRE_ONLY_KEYS
);

export const COMBAT_STATE_ALLOWLIST: ReadonlySet<string> = capturedKeys(
    COMBAT_STATE_DISPOSITIONS,
    []
);

/** The keys an object of `kind` is captured on: the rows it always carries,
 *  the inert ones and the wire-only tail. A key carried under a condition is
 *  NOT here: `lowerStack` admits it where it checks the condition. */
export function stackKeysCarriedBy(kind: StackEntryKind): ReadonlySet<string> {
    const out = new Set<string>(STACK_ITEM_WIRE_ONLY_KEYS);
    const rows = Object.entries(STACK_ITEM_DISPOSITIONS);
    for (let i = 0; i < rows.length; i++) {
        const [key, row] = rows[i];
        if (row.kind === "inert") out.add(key);
        else if (row.kind === "lowered" && row.on[kind] === true) out.add(key);
    }
    return out;
}

/** Whether a field's value says anything: `undefined`, `null`, `false`, `0`,
 *  an empty array and an empty object are what an absent field says, so a
 *  ledger the engine resets to `[]` or `{}` is not a fact to refuse on. */
export function carriesValue(value: unknown): boolean {
    if (value === undefined || value === null) return false;
    if (value === false || value === 0) return false;
    if (Array.isArray(value)) return value.length > 0;
    if (typeof value === "object") return Object.keys(value).length > 0;
    return true;
}

/** The keys of `value` present with a value and outside `captured` — the
 *  fields the spec does not carry. `alsoCaptured` exempts keys captured for
 *  this one object only; `skip` the ones reported by their own line. */
export function uncapturedKeys(
    value: object,
    captured: ReadonlySet<string>,
    alsoCaptured?: ReadonlySet<string>,
    skip?: ReadonlySet<string>
): string[] {
    return Object.keys(value)
        .filter(
            (key) =>
                !captured.has(key) &&
                !alsoCaptured?.has(key) &&
                !skip?.has(key) &&
                carriesValue((value as Record<string, unknown>)[key])
        )
        .sort();
}
