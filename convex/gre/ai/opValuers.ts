// Per-Op value model — the OP_VALUERS dispatch table. Mirrors the
// interpreter's `OP_EXECUTORS`: one entry per Op, keyed by Op name. Where an
// executor APPLIES an Op to game state, a valuer VALUES it — projecting it
// onto the fixed feature basis (`featureBasis.ts`) as a Forge-scale
// `{ points, tags }`. A script's value is the walker's sum over its Ops
// (`valueEffectScript`).
//
// Every `status:"implemented"` Op is either valued here or a
// walker-handled structural construct; the coverage guard
// (`convex/cards/__tests__/opValuerCoverage.bot.test.ts`) fails CI on any
// implemented Op that is neither, and its allowlist is empty.
//
// Player-ref signs are read from the Op, never assumed: `dealDamage` aimed at
// a player may be self-directed (recoil/symmetric riders), `divideIntoPiles`
// takes the adversarial chooser's worst-case split rather than the piles'
// average, and `sacrifice` signs by whose permanent it is (an arbitrary
// announced permanent may be the opponent's).
//
// Point magnitudes are on `evaluate.ts`'s Forge scale (a 2/2 vanilla ≈ 170, one
// life ≈ 8, one untapped mana ≈ 12). They are hand-tuned for ORDERING (a burn/
// removal spell must out-score a do-nothing spell of equal mana value) and
// checked against the blade suite.

import type {
    EffectCardFilter,
    EffectOp,
    EffectManaPool,
    EffectMoveZone,
    EffectPlayerRef,
    EffectPredicate,
    EffectRef,
    EffectSignedValue,
    EffectCaptureSource,
    EffectForEachSelector,
    EffectValue,
    PlayerCounterKind,
    RevealRouteDestination,
} from "../../cards/types";
import { isChoiceCountRange } from "../../cards/types";
import { creatureValueRaw } from "../creatureBody";
import { PLAYER_COUNTER_IS_RESOURCE } from "../playerCounters";
import type { Feature, OpValue, ValueTag } from "./featureBasis";
import { ZERO_OP_VALUE } from "./featureBasis";
import type {
    EachPlayerSide,
    HandStep,
    GroundingContext,
    StepGate,
    SweepOutcome,
} from "./grounding";
import { contextFreeGrounding, isEachPlayerRef } from "./grounding";
import { withOwnAnnouncement } from "./targetSlots";
import { namedSweepOf, namedSweepsOf, readAsSweep } from "./namedSweep";
import {
    blinkReturnedBindings,
    isOwnBlinkHalf,
    ownBlinkedPicks,
} from "./pendingReturn";
import { isDefensiveKeyword } from "./defensiveKeyword";
import { isProtectionAbility } from "../protection";
import { filtersLands } from "./capabilities/rules/reads";

type OpOf<K extends EffectOp["op"]> = Extract<EffectOp, { op: K }>;

// --- Fitted per-dimension unit prices (issue #3398, PRD #3397) -------------
// The hand-picked point constants this table replaced — `DESTROY_VALUE = 160`,
// `EXILE_VALUE`, `COUNTER_VALUE`, `DAMAGE_PER_POINT`, `CARD_VALUE`,
// `LIFE_PER_POINT`, `RAMP_PER_MANA`, `PUMP_PER_STAT`, `TOKEN_DISCOUNT`,
// `GRANT_ABILITY_VALUE`, `REGENERATE_VALUE` and their siblings — are DELETED,
// not renamed. Each was a magnitude no fit could reach and no board could
// move: `DESTROY_VALUE` priced Stone Rain at a 2/2 whether it faced an empty
// battlefield or a Shivan Dragon, so announcing it against a 17-point land
// cost 205 margin points and the Bot never cast it (issue #3322).
//
// In their place: `EvalWeights.latent` carries ONE fitted weight per
// `FEATURE_BASIS` dimension — the price of one UNIT of that dimension (see
// `LatentWeights` in `evalWeights.ts` for what a unit IS per dimension) — read
// off the grounding context (`ctx.latent`, so a ladder variant or a weight fit
// moves it with no code edit). A valuer's job is now to say HOW MANY UNITS its
// Op is worth, never what a unit costs.
//
// For a TARGETED, board-affecting Op the unit count is not a constant either:
// it is the realised board loss of the Op's best legal target on the CURRENT
// board over the representative victim's (`victimUnitsFor` below, backed by
// `ai/latentBoard.ts`). With no board attached it is exactly 1, which is what
// reproduces every pre-#3398 number byte-for-byte.
//
// A guard greps the deleted names back out: `latentWeights.bot.test.ts`.

/** How much of a victim's realised worth each removal SHAPE actually takes,
 *  as an exact fraction of the `boardRemoval` unit — dimensionless, never a
 *  price. Written `(weight * num) / den` at every use site (multiply BEFORE
 *  dividing) so the product is exact in binary and the pre-#3398 integers are
 *  reproduced without float drift. */
const REMOVAL_COMPLETENESS = {
    /** The baseline shape — `destroy` takes the whole permanent. */
    destroy: { num: 1, den: 1 },
    /** Exile — no regeneration, no graveyard recursion, a hair more. */
    exile: { num: 35, den: 32 },
    /** An edict: the chooser keeps their best, and a symmetric "each player
     *  sacrifices" also hits the caster. */
    edict: { num: 3, den: 4 },
    /** Stealing a permanent: denial plus a body, but revertible. */
    gainControl: { num: 15, den: 16 },
    /** The same steal "until end of turn" (CR 611.2a): one attack and one
     *  blocker fewer, and the permanent goes back. */
    gainControlThisTurn: { num: 1, den: 4 },
    /** A fight (CR 701.14a) the lens cannot read as a pair: the victim dies
     *  only when the fighter's power reaches its toughness, and the fighter
     *  takes damage back — a conditional half of a removal, not the whole. */
    fight: { num: 1, den: 2 },
} as const;

/** The `tempo` twin of `REMOVAL_COMPLETENESS`: how much of a bounced victim's
 *  worth each `moveZone` destination takes, as a fraction of the `tempo` unit
 *  (one representative permanent returned to hand). */
const RETURN_COMPLETENESS = {
    hand: { num: 1, den: 1 },
    /** To library / exile / graveyard — a tuck, slightly less than a bounce
     *  in this basis (the card is gone, but so is the chance to recast it). */
    tuck: { num: 9, den: 11 },
    /** Graveyard → TOP of the library (issue #2713, Volrath's Stronghold):
     *  the card genuinely comes back, so it prices on `recursion` like a
     *  reanimation rather than on `tempo` like a tuck — tempered because it
     *  arrives a draw later and consumes that draw, not the battlefield. */
    topOfLibrary: { num: 5, den: 6 },
} as const;

/** The `disruption` twin: how much of a countered spell each stack-departure
 *  destination takes (CR 400.7). `library-bottom` reads as answered for the
 *  rest of the game and prices AT the unit; `library-top` eats the owner's
 *  next draw; `hand` is pure tempo, materially half an answer. */
const STACK_DEPARTURE_COMPLETENESS = {
    "library-bottom": { num: 1, den: 1 },
    "library-top": { num: 11, den: 13 },
    hand: { num: 1, den: 2 },
    // CR 701.65a — airbend's departure, the one card that names this leg: its
    // owner recasts it for {2}, so it answers the tempo and the mana, a shade
    // above a bounce.
    exile: { num: 2, den: 3 },
} as const;

/** The `protection` twin: a one-shot destroy-proof shield is the unit. */
const PROTECTION_COMPLETENESS = {
    /** Fog-style / two-way shield with no scalar amount. */
    flatPrevent: { num: 7, den: 6 },
    /** Player-wide "can't be attacked except by flying/islandwalk" — ground
     *  only, so a tempered protection. */
    evasionGatedAttacks: { num: 1, den: 3 },
    /** Player-wide untargetable + ALL damage prevented for a full turn cycle
     *  — strictly stronger than Island Sanctuary (no evasion carve-out,
     *  covers burn and abilities too). */
    fromEverything: { num: 3, den: 4 },
    /** Player-wide untargetable (hexproof / shroud) until end of turn — no
     *  damage prevented, and only targeted spells and abilities stopped, for
     *  one turn: weaker than the ground-attack shield. */
    playerUntargetableThisTurn: { num: 1, den: 6 },
    /** "Spells you control can't be countered this turn" — no damage
     *  prevented and no permanent shielded: it only blanks the counterspells
     *  aimed at this turn's spells, the same one-turn reach as player
     *  hexproof. */
    spellsUncounterableThisTurn: { num: 1, den: 6 },
} as const;

/** Price `units` units of `feature` under the context's fitted weights. */
function priced(ctx: GroundingContext, feature: Feature, units = 1): number {
    return ctx.latent.weights[feature] * units;
}

/** Price a completeness-scaled unit exactly: `(weight * num) / den * units`,
 *  multiplying before dividing so an exact binary fraction stays exact. */
function pricedFraction(
    ctx: GroundingContext,
    feature: Feature,
    { num, den }: { num: number; den: number },
    units = 1
): number {
    return ((ctx.latent.weights[feature] * num) / den) * units;
}

const NONCREATURE_TOKEN_VALUE = 40; // a Clue/Treasure/Food-style utility token
export const SAC_SELF_COST = -40; // sacrificing your OWN permanent (a cost)

// --- Backfill-Op point weights (issue #1430) --------------------------------
const ENERGY_PER_POINT = 6; // an energy counter — a smaller, synergy-gated resource
const EXPERIENCE_PER_POINT = 14; // CR 122.1 — an experience counter: energy-like, but
// PERMANENT (no rule removes it, and it survives its source dying — CR 122.2 is
// object-scoped) and COMPOUNDING (each one makes every later trigger bigger),
// so it prices above a one-shot energy counter and near a life point's weight.
const POISON_PER_COUNTER = 16; // CR 122.1f — ten poison counters LOSE the game, so one
// counter is a tenth of a kill: priced at 2x a life point (`latent.lifeSwing`),
// the same "life total is 20, poison is 10" ratio, no engine card exposes it
// yet (the `addPlayerCounter` Op admits it; infect damage has its own path).
const ATTACH_VALUE = 15; // reconfigure/equip-style self-attach — a small pump bump
const MONARCH_VALUE = 70; // CR 726.2 — a recurring end-step draw, contested
const DISCARD_VALUE = 40; // a single discarded card — a hair under a drawn card
const WHOLE_HAND_DISCARD_VALUE = 110; // representative whole-hand discard (~3 cards)
const CARD_SELECTION_VALUE = 30; // lookDistribute/digMatchingToHand — an impulse-drawn card
const SCRY_PER_CARD_VALUE = 10; // one card of scry-style selection
// CR 701.54 — one temptation: a lasting evasion-and-legendary rider and one
// more level of the Ring, about a scry plus a small pump.
const RING_TEMPTS_VALUE = 40;
const MILL_PER_CARD_VALUE = 6; // one milled card — a small library-resource shift
const GRANT_GRAVEYARD_PLAY_VALUE = 80; // broad graveyard-replay permission (board-scaling)
const RESTRICT_CASTING_VALUE = 20; // a turn-scoped "can't cast" denial
const RESTRICT_LAND_PLAY_VALUE = 15; // a turn-scoped "can't play lands" denial
const EXTRA_LAND_DROP_VALUE = 15; // one more land play this turn — the mirror of the denial above (a land in hand is not checked: the hand is the planner's, not the valuer's)
const RESTRICT_ACTIVATION_VALUE = 15; // a turn-scoped "can't activate" denial
const RESTRICT_LIFE_GAIN_VALUE = 15; // a game-long "can't gain life" denial — lasting, but worth only the gains the player would have made
const RESTRICT_LIFE_GAIN_THIS_TURN_VALUE = 5; // the same denial for one turn only (CR 514.2) — the gains of a single turn, a third of the game-long lock
const GRANT_CAST_TIMING_VALUE = 8; // a "cast as though flash" self-grant (tempo)
const GRANT_SPELL_MANA_SUBSTITUTION_VALUE = 8; // one spell's colours fixed
const GRANT_MANA_SUBSTITUTION_VALUE = 10; // a whole turn's colours fixed
const RESTRICT_COMBAT_VALUE = 45; // a targeted "can't attack/block" soft removal
const SET_BASE_PT_VALUE = 45; // a base-P/T set (CR 613.4b) — mostly a shrink/neutralize
const LOSE_ALL_ABILITIES_VALUE = 60; // an ability strip (CR 613.1f) — a neutralize that also takes evasion/engines, so above a bare P/T set
const PUT_BACK_PER_CARD = 5; // Brainstorm-style card-selection upside, per card
const SHUFFLE_SELF_VALUE = 10; // dodges the graveyard — small recursion-adjacent upside
const EXILE_SELF_VALUE = -5; // opposite of shuffleSelfIntoLibrary — forfeits graveyard recursion (Regrowth-style) on the resolving card itself, a small downside
const TAP_UNTAP_VALUE = 20; // Icy Manipulator-style tempo swing
const SKIP_UNTAP_VALUE = 18; // a one-shot "doesn't untap" lock — a delayed tap
const TRANSFORM_VALUE = 30; // a self-directed flip, assumed net-beneficial
// CR 709.5f — unlocking a door hands the permanent that half's rules text: the
// same self-directed upgrade a transform is, priced like one.
const UNLOCK_HALF_VALUE = 30;
// CR 709.5g — locking a door strips that half's rules text, a partial
// neutralize: half of what an unlock adds, like a soft removal on one door.
const LOCK_HALF_VALUE = 15;
// CR 712 / 400.7 (issue #2380) — an exile-and-return-transformed flip is a
// strictly bigger deal than the in-place one: the ORI template's back faces are
// planeswalkers, so the controller trades a small creature for a loyalty engine.
// Priced above TRANSFORM_VALUE but well below EMBLEM_VALUE — the upgrade is
// real, but it is also a CR 400.7 zone change that sheds counters and
// attachments, so it is not unambiguously free.
const EXILE_RETURN_TRANSFORMED_VALUE = 45;
const ANIMATE_DISCOUNT = 0.7; // an animated permanent isn't a "real" creature card
const EMBLEM_VALUE = 150; // a durable, uncounterable ultimate-style effect
const EXTRA_TURN_VALUE = 300; // CR 500.7 — an entire additional turn
// CR 500.8 — an additional COMBAT phase, not an additional turn. Pinned to the
// combat share of `EXTRA_TURN_VALUE`'s own published decomposition ("draw (150)
// + untap/main tempo (50) + combat (150)", `search.ts`), so the two prices stay
// consistent by construction instead of by coincidence.
const EXTRA_COMBAT_VALUE = 150;
const SKIP_TURN_VALUE = 300; // CR 614.10 — forfeiting an entire turn, the mirror of EXTRA_TURN_VALUE
const CONTROL_TURN_VALUE = 300; // CR 724.5 — a whole turn of the player's decisions made by someone else: priced as the turn they lose (SKIP_TURN_VALUE), the floor of what a controller does with it
const WIN_GAME_VALUE = 100000; // CR 104.2a — an alternate win condition
const RANGED_TOPDECK_PER_CARD = 3; // Sylvan Library-style selection upside per pool card, smaller than putBack since it's an optional life-gated pick, not a free reorder
const SKIP_DRAW_STEP_SELF_VALUE = -40; // CR 504.1/500.8 — forfeiting your OWN draw step is a real cost, a hair under one `latent.cardAdvantage` unit (the shipped card, Elfhame Sanctuary, pairs it with a land-to-hand upside elsewhere in the script)
const SKIP_DRAW_STEP_DISRUPTION_VALUE = 40; // the mirror case — denying ANOTHER player's draw step is turn-based card denial, worth the same one card, signed positive

// --- Backfill-Op point weights (issue #1515) --------------------------------
// castDuringResolution (CR 608.2f) and createTokenCopy (CR 707.2 + CR 111.1)
// were the LAST two `OP_VALUER_BACKFILL` rows (issue #1430's charter backfill
// deferred them for spell-level/runtime lookahead the flat model doesn't have)
// — valued here the same way every other lookahead-shaped Op already is: a
// representative flat magnitude, always `board-scaling` since the realized
// worth (which spell gets cast; the copied body's stats) is unknown until
// resolution.
const CAST_DURING_RESOLUTION_FREE_VALUE = 55; // a free mini-cast (Cascade-style) — a hair above a drawn card (one `latent.cardAdvantage` unit), since no mana is spent
const CAST_DURING_RESOLUTION_PAID_VALUE = 20; // a pay-the-cost mini-cast — the mana cost offsets most of the card's own worth
const CASCADE_VALUE = 50; // CR 702.85a (issue #3216) — a free mini-cast of a cheaper spell off the top, a hair UNDER CAST_DURING_RESOLUTION_FREE_VALUE: the caster does not choose the card, the walk can miss entirely, and the remainder is buried
const COPY_TOKEN_REPRESENTATIVE_STAT = 2; // unknown copied body's P/T — same representative magnitude `grounding.ts`'s CF_ASSUMED_REF uses for a bound ref

/** The WALK-LOCAL binding scope threaded down an Effect Script by
 *  `valueEffectScript`. Purely syntactic — derived from the script's own Ops,
 *  never from live state, so both grounding modes see the identical
 *  attribution and no `ContextAwareResolvers` entry is owed. Kept OFF
 *  `GroundingContext` deliberately: a grounding context answers "what does
 *  this ref mean at the decision node", while this answers "which earlier Op
 *  in THIS script bound this name" — a fact of the script, scoped to one walk.
 *
 *  `controllerChosenPicks` holds the picks-binding names a `choice` Op whose
 *  `player` is the literal `"controller"` has bound. A `sacrifice` over such a
 *  binding is the CASTER's own permanent (a cost), not an edict.
 *
 *  `coinFlipSeriesWinProbability` maps a `coinFlipSeries` `bindLosses` name to
 *  the probability that series lands at zero losses — CR 705.1's
 *  equal-likelihood flip is independent each time, so `count` flips ALL won is
 *  `0.5 ** count`. Read by `if`'s walker below (CR 705.2 is the win/loss half
 *  — see that citation) to discount a "won every flip" branch instead of
 *  assuming it happens for free: `chooseNumber` / `coinFlipSeries` themselves
 *  are correctly ZERO-valued (their whole consequence is the branch that reads
 *  the binding back), so nothing else in the walk ever prices the ODDS of
 *  getting there. Without it a script conditioned on a coin-flip win priced
 *  its `then` branch as certain, and Squee's Revenge's hand-value out-priced
 *  Lightning Bolt: `evaluate.ts`'s `hand` term rated NEVER casting it above
 *  every real line of play.
 *
 *  `counteredSourceBindings` holds the names a `counter`'s `bindSource` binds
 *  — written ONLY when the countered object is a permanent's ability (CR
 *  113.7a), so every Op that reads one is a rider that fires on one of the two
 *  stack-object kinds the counter could name. Read by
 *  {@link contingentBindingWeight}.
 *
 *  `ownPermanents` holds the names bound to a permanent the script itself put
 *  onto its controller's battlefield (`ownPermanentBoundBy`). Read by
 *  {@link namesOwnPermanent}.
 *
 *  `ownSacrificePools` maps a `controllerChosenPicks` name bound by a
 *  `sacrifice-permanents` pick of the controller's OWN battlefield, at a
 *  literal count, to that pick's filter and count: what a lens attached to a
 *  real board reads the sacrifice's cost off (`LatentLens.ownSacrificeUnits`). */
type ScriptScope = {
    readonly controllerChosenPicks: ReadonlySet<string>;
    readonly ownSacrificePools: ReadonlyMap<string, OwnSacrificePool>;
    readonly coinFlipSeriesWinProbability: ReadonlyMap<string, number>;
    readonly counteredSourceBindings: ReadonlySet<string>;
    readonly ownPermanents: ReadonlySet<string>;
    /** Names bound by an `exile` of another player's permanent that a
     *  delayed trigger of the same script returns to the battlefield
     *  ({@link withTemporaryExiles}) — and, inside that trigger's body, the
     *  `capture` aliases of those names. */
    readonly temporaryExiles: ReadonlySet<string>;
    /** Names bound by a `choice` only land cards pass ({@link withLandPick}). */
    readonly landPicks: ReadonlySet<string>;
    /** Sets an earlier `forEach` froze under its `bindAll`, by the sweep that
     *  made them ({@link namedSweepOf}): "those creatures" is worth what
     *  sweeping them is. */
    readonly namedSweeps: ReturnType<typeof namedSweepsOf>;
};

/** The scope a script walk starts from — nothing bound yet. */
const EMPTY_SCRIPT_SCOPE: ScriptScope = {
    controllerChosenPicks: new Set<string>(),
    ownSacrificePools: new Map<string, OwnSacrificePool>(),
    coinFlipSeriesWinProbability: new Map<string, number>(),
    counteredSourceBindings: new Set<string>(),
    ownPermanents: new Set<string>(),
    temporaryExiles: new Set<string>(),
    landPicks: new Set<string>(),
    namedSweeps: new Map(),
};

/** A valuer: projects one Op onto the feature basis under a grounding mode,
 *  plus the walk-local binding scope (`ScriptScope`) accumulated by the ops
 *  BEFORE it in the same script. Almost every valuer reads only `(op, ctx)`
 *  and is declared with two parameters — that stays assignable. */
type Valuer<K extends EffectOp["op"]> = (
    op: OpOf<K>,
    ctx: GroundingContext,
    scope: ScriptScope
) => OpValue;

/** Attach `board-scaling` when a resolved amount grows with hidden/board state
 *  (so the caller knows the scalar is a floor). */
function tagScaling(scaling: boolean, ...tags: ValueTag[]): ValueTag[] {
    return scaling ? tags.concat(["board-scaling"]) : tags;
}

/** `{ target }` announced slot → the Op should carry a `targeted` prior
 *  (a `{ ref }` / `{ player }` selector does not). */
function isAnnouncedTarget(sel: object): boolean {
    return "target" in sel;
}

/** The FLAT announced target-slot index a selector names (`{ target: 2 }`),
 *  or `undefined` for every other selector shape. The index the latent board
 *  lens resolves a requirement — and therefore a victim — from. */
function announcedSlot(sel: object): number | undefined {
    if (!("target" in sel)) return undefined;
    const slot = (sel as { target: unknown }).target;
    return typeof slot === "number" ? slot : undefined;
}

/** How many `boardRemoval`-scale UNITS a board-affecting Op takes off the
 *  board (issue #3398): the realised loss of the best legal victim of its
 *  announced target slot on the board being valued, over the representative
 *  victim's.
 *
 *  Exactly `1` — one representative victim, which reproduces every pre-#3398
 *  constant byte-for-byte — in the three cases where the board cannot answer:
 *  a NON-announced selector (a bound ref; a sweeper's `forEach` $each is
 *  priced by `sweptForEachValue` instead when the board can answer), no board
 *  attached at all (a context-free valuation: the Bot Drafter's pick
 *  heuristic, the resolution-choice ordering), or a slot whose requirement the
 *  lens cannot read (a modal card's per-mode targets). `0` only when a board
 *  IS attached and holds no legal victim — the empty-board case the fixed
 *  constant got most wrong. */
/** Whether an object selector names something the latent model priced off the
 *  BATTLEFIELD (issue #2713). `victimUnits` answers `undefined` for every slot
 *  it could not find there — a graveyard card, an exile card, a player — which
 *  is exactly the distinction `moveZonePoints` needs to tell a tuck from a
 *  recursion when both spell their destination `"library-top"`. */
function isBoardVictim(sel: object, ctx: GroundingContext): boolean {
    const slot = announcedSlot(sel);
    if (slot === undefined) return false;
    return ctx.latent.victimUnits(slot) !== undefined;
}

function victimUnitsFor(sel: object, ctx: GroundingContext): number {
    const slot = announcedSlot(sel);
    if (slot === undefined) return 1;
    return ctx.latent.victimUnits(slot) ?? 1;
}

/** The Ops whose victim a `forEach`'s `$each` names and whose price is
 *  `victimUnitsFor` its target — the removal verbs `sweptForEachValue` may
 *  price by the board's net surplus. */
const SWEEP_REMOVAL_OPS: ReadonlySet<string> = new Set(["destroy", "exile"]);

/** True when `sel` is the `forEach` iteration variable itself. */
function isEachRef(sel: unknown): boolean {
    return (
        typeof sel === "object" &&
        sel !== null &&
        "ref" in sel &&
        sel.ref === "$each"
    );
}

/** Issue #4773 — a `forEach` over the battlefield whose body only removes
 *  `$each`, priced by what it takes off THIS board (`LatentLens.sweepUnits`):
 *  the body is valued ONCE with `$each` as the representative victim and
 *  scaled by the net units, so the completeness of each verb (`destroy` vs
 *  `exile`) carries over unchanged.
 *
 *  Issue #4781 — two more bodies of ONE Op on `$each`, each a removal of
 *  what the member loses, priced as the `destroy` it amounts to:
 *   - `dealDamage`: the members that damage kills (CR 704.5g moves a
 *     lethally-damaged creature to the graveyard, CR 701.8a's destination).
 *     The representative price for damage to an object — one `damage` unit
 *     per point — knows nothing about who survives, and the surplus a
 *     damage sweep takes is who dies, not how much it deals;
 *   - `moveZone` to hand: what each member loses NET of its card coming back
 *     to its owner's hand (`SweepOutcome` `returnsToHand`). The `tempo` unit
 *     prices ONE representative bounce and would count the returned card as
 *     gone; measured against `evaluate`, three bounced 2/2s realise a
 *     fraction of it, and the fit could not reach it by `tempo` alone.
 *
 *  `undefined` when the body does anything else or the lens cannot read the
 *  selector — the caller keeps the representative-count valuation. */
function sweptForEachValue(
    op: Extract<EffectOp, { op: "forEach" }>,
    ctx: GroundingContext,
    scope: ScriptScope
): OpValue | undefined {
    const removesEachOnly =
        op.effects.length > 0 &&
        op.effects.every(
            (e) =>
                SWEEP_REMOVAL_OPS.has(e.op) &&
                "target" in e &&
                isEachRef(e.target)
        );
    if (removesEachOnly) {
        const units =
            op.select.set === "targets"
                ? announcedMemberUnits(op.select, ctx)
                : ctx.latent.sweepUnits(op.select);
        if (units === undefined) return undefined;
        const per = valueEffectScript(
            op.effects,
            ctx,
            withEachMember(scope, op.select)
        );
        return { points: per.points * units, tags: per.tags };
    }
    const outcome = singleOpSweepOutcome(op.effects, ctx);
    if (outcome === undefined) return undefined;
    const units = ctx.latent.sweepUnits(op.select, outcome.outcome);
    if (units === undefined) return undefined;
    return {
        points: pricedFraction(
            ctx,
            "boardRemoval",
            REMOVAL_COMPLETENESS.destroy,
            units
        ),
        tags: [outcome.tag, "board-scaling"],
    };
}

/** Issue #10607 — the `boardRemoval` units a `forEach { set: "targets" }`
 *  takes off THIS board. Its members ARE the announced targets (CR 115.1), so
 *  member `i` is slot `i` and the lens prices it as `victimUnitsFor` prices a
 *  `{ target: i }` — the best legal victim of that slot, never the
 *  creature-sized representative a bare `$each` reads. Without it a
 *  land-destruction sorcery held in hand was worth a creature kill while its
 *  only legal victim was one land, and casting it always read as a loss.
 *  Counts as many members as the grounding assumes (`forEachCount`).
 *  `undefined` when any slot is unreadable (no board attached, a modal
 *  card) — the caller keeps the representative-count valuation. */
function announcedMemberUnits(
    select: EffectForEachSelector,
    ctx: GroundingContext
): number | undefined {
    const members = ctx.forEachCount(select).amount;
    let units = 0;
    for (let slot = 0; slot < members; slot++) {
        const slotUnits = ctx.latent.victimUnits(slot);
        if (slotUnits === undefined) return undefined;
        units += slotUnits;
    }
    return units;
}

/** The `SweepOutcome` of a one-Op `forEach` body on `$each` that
 *  `sweptForEachValue` prices as removal, with the tag its valuer carries —
 *  or `undefined` for any other body. */
function singleOpSweepOutcome(
    effects: readonly EffectOp[],
    ctx: GroundingContext
): { outcome: SweepOutcome; tag: ValueTag } | undefined {
    if (effects.length !== 1) return undefined;
    const [only] = effects;
    if (only.op === "dealDamage" && isEachRef(only.to)) {
        return {
            outcome: {
                kind: "lethalDamage",
                amount: ctx.value(only.amount).amount,
            },
            tag: "boardRemoval",
        };
    }
    if (isEachReturnedToHand(only)) {
        return { outcome: { kind: "returnsToHand" }, tag: "tempo" };
    }
    return undefined;
}

/** A `moveZone` returning a `forEach`'s `$each` to its owner's hand. */
function isEachReturnedToHand(op: EffectOp): boolean {
    return (
        op.op === "moveZone" &&
        "to" in op &&
        op.to === "hand" &&
        "target" in op &&
        isEachRef(op.target)
    );
}

/** Issue #5162 (ADR 0151) — the Differential Reading of a one-shot
 *  `forEach { set: "players" }` whose body acts on `$each`: on a real board
 *  the body is valued once per player, `$each` bound to that player
 *  (`eachPlayerGrounding`), and the sides summed — the opponent's realised
 *  loss minus the caster's own. The walker's representative member (ONE
 *  walk, `$each` read as the caster by the context-free `isSelf`) cannot
 *  know who a Wheel of Fortune hurts more; the board can.
 *
 *  `undefined` — the representative-member valuation stands, byte-identical
 *  — when no board is attached, the body holds an Op this reading cannot
 *  attribute to one side (`isEachPlayerSideOp`), or a side read nothing off
 *  the board (a body of symmetric Ops only, which the representative walk
 *  already prices). */
function eachPlayerDifferentialValue(
    op: Extract<EffectOp, { op: "forEach" }>,
    ctx: GroundingContext,
    scope: ScriptScope
): OpValue | undefined {
    if (op.select.set !== "players") return undefined;
    const lens = ctx.latent;
    if (!lens.eachPlayerDifferential) return undefined;
    if (!op.effects.every((e) => isEachPlayerSideOp(e, op.effects))) {
        return undefined;
    }
    const tags = new Set<ValueTag>(["board-scaling"]);
    const points = lens.eachPlayerDifferential((side) => {
        const v = valueEachPlayerSide(op.effects, ctx, side, scope);
        const tList = v.tags;
        for (let i = 0; i < tList.length; i++) {
            const t = tList[i];
            tags.add(t);
        }
        return v.points;
    });
    if (points === undefined) return undefined;
    tags.delete("self-cost");
    // Issue #5560 — the HELD price, a fitted fraction of the swing: credited
    // in full it IS what the cast realises, and casting ties holding.
    return {
        points: points * (lens.heldDifferentialFraction ?? 1),
        tags: [...tags],
    };
}

/** Issue #5162 — one side of a Differential Reading: every Op of `body`
 *  valued with `$each` bound to `side`. An edict's `sacrifice` is priced off
 *  that side's board here, from its `choice`'s filter and count — the
 *  binding a `sacrifice` valuer reads cannot name either — at the `destroy`
 *  completeness a sweep's member takes (`sweptForEachValue`): what the
 *  chooser gives up is known, it is the cheapest.
 *
 *  Issue #5573 — a `draw` is priced off the side's board
 *  (`EachPlayerSide.drawUnits`), the one authority the each-step engine
 *  reads too, into the hand the body's earlier Ops leave behind
 *  (`EachPlayerHand`): Wheel of Fortune's seven land in an emptied hand. */
function valueEachPlayerSide(
    body: readonly EffectOp[],
    ctx: GroundingContext,
    side: EachPlayerSide,
    scope: ScriptScope
): OpValue {
    const sideCtx = eachPlayerGrounding(ctx, side);
    const hand = new EachPlayerHand(side);
    let total = ZERO_OP_VALUE;
    for (let i = 0; i < body.length; i++) {
        const op = body[i];
        if (op.op === "draw") {
            const count = hand.drawCount(op.count);
            total = addValues(
                total,
                sideDraw(count, side, sideCtx, hand.steps)
            );
            hand.record({ kind: "draws", count });
            continue;
        }
        const handEdict = op.op === "discard" && handEdictChoiceFor(op, body);
        if (handEdict) {
            const count = groundedEdictCount(side, handEdict);
            const worth = side.discardWorth(count);
            total = addValues(total, {
                points: side.own ? -worth : worth,
                tags: ["cardAdvantage"],
            });
            hand.record({ kind: "discards", count });
            continue;
        }
        if (op.op === "discard") hand.record({ kind: "leaves" });
        // Issue #8295 — a graveyard's own worth is what the later `draw`
        // finds in the library (`handAfter`): nothing to price at this Op.
        if (op.op === "moveZone" && isWholeGraveyardToLibrary(op)) {
            hand.record({ kind: "graveyardShuffledIn" });
            continue;
        }
        if (op.op === "moveZone") hand.shuffleIn(op);
        const edict = op.op === "sacrifice" && edictChoiceFor(op, body);
        if (edict) {
            total = addValues(total, sideEdictLoss(side, edict, sideCtx));
            continue;
        }
        total = addValues(total, valueOp(op, sideCtx, scope));
    }
    return total;
}

/** Issue #5573 — `side`'s hand as one side's walk of a one-shot body leaves
 *  it: the steps a later `draw` lands after (`HandStep`), and its size, read
 *  off the board and replayed through them, for a `bindCount` taken
 *  when a whole hand is shuffled in (Winds of Change's "draws that many").
 *  Only the Ops `isEachPlayerSideOp` admits reach it, and each of those
 *  either leaves the hand alone or is one of the steps. */
class EachPlayerHand {
    readonly steps: HandStep[] = [];
    private readonly bound = new Map<string, number>();
    private readonly side: EachPlayerSide;

    constructor(side: EachPlayerSide) {
        this.side = side;
    }

    /** The hand's size after the steps so far; `undefined` when the board
     *  cannot ground it, which voids the side (`groundCount`). */
    private sizeNow(): number | undefined {
        let size = this.side.groundCount({
            count: { zone: "hand", controller: { ref: "$each" } },
        });
        if (size === undefined) return undefined;
        const stepList = this.steps;
        for (let i = 0; i < stepList.length; i++) {
            const step = stepList[i];
            if (step.kind === "draws") size += step.count;
            else if (step.kind === "discards") {
                size = Math.max(0, size - step.count);
            } else if (step.kind !== "graveyardShuffledIn") size = 0;
        }
        return size;
    }

    record(step: HandStep): void {
        this.steps.push(step);
    }

    /** A whole-hand `moveZone` into the library: binds the count of cards it
     *  moves when it names one. */
    shuffleIn(op: Extract<EffectOp, { op: "moveZone" }>): void {
        if (!isWholeHandToLibrary(op)) return;
        if ("bindCount" in op && op.bindCount !== undefined) {
            this.bound.set(op.bindCount, this.sizeNow() ?? 0);
        }
        this.record({ kind: "shuffledIn" });
    }

    /** A draw's count: a literal, or the count a shuffle-in bound. */
    drawCount(count: EffectValue): number {
        if (typeof count === "number") return count;
        if ("ref" in count) return this.bound.get(count.ref) ?? 0;
        return 0;
    }
}

/** Issue #5162 — what `side` gives up to an edict, off its own board: the
 *  cheapest members its `choice`'s filter and count name, at the `destroy`
 *  completeness a sweep's member takes (`sweptForEachValue`) — what the
 *  chooser gives up is known, it is the cheapest. Lost by that player.
 *  Issue #5575 — the standing engine's edict side reads it too. */
function sideEdictLoss(
    side: EachPlayerSide,
    edict: EachPlayerEdictChoice,
    sideCtx: GroundingContext
): OpValue {
    const count = groundedEdictCount(side, edict);
    const units = side.sacrificeUnits(edict.filter, count) ?? 0;
    const taken = pricedFraction(
        sideCtx,
        "boardRemoval",
        REMOVAL_COMPLETENESS.destroy,
        units
    );
    return { points: side.own ? -taken : taken, tags: ["boardRemoval"] };
}

/** Issue #5628 — what `side` gives up to a bounce of its own permanents,
 *  off its own board: the members its `choice`'s filter and count name whose
 *  loss NET of their worth back in hand is the cheapest
 *  (`EachPlayerSide.bounceUnits`), at the `destroy` completeness a bounce
 *  sweep's net takes (`sweptForEachValue`). Lost by that player. Not scaled
 *  by `recoverableSweepFraction`, as the edict branch is not: a recast
 *  creature is bounced again at the next firing, so a standing engine's
 *  swing does not decay the way a one-shot sweep's does. */
function sideBounceLoss(
    side: EachPlayerSide,
    bounce: EachPlayerEdictChoice,
    sideCtx: GroundingContext
): OpValue {
    const count = groundedEdictCount(side, bounce);
    const units = side.bounceUnits(bounce.filter, count) ?? 0;
    const taken = pricedFraction(
        sideCtx,
        "boardRemoval",
        REMOVAL_COMPLETENESS.destroy,
        units
    );
    return { points: side.own ? -taken : taken, tags: ["tempo"] };
}

/** Issue #5559 — how many members `side` gives up to an edict: its literal
 *  count, or the computed one grounded on `side`'s board (a keep-N edict's
 *  "the rest"), never below zero (CR 107.1b). A count the board cannot
 *  ground voids the side (`EachPlayerSide.groundCount`) and reads 0 here. */
function groundedEdictCount(
    side: EachPlayerSide,
    choice: EachPlayerEdictChoice
): number {
    return Math.max(0, side.groundCount(choice.count) ?? 0);
}

/** Issue #5162 — the side `ref` names during one side of a Differential
 *  Reading, or `undefined` on every other walk. */
function eachPlayerSideOf(
    ref: EffectPlayerRef,
    ctx: GroundingContext
): EachPlayerSide | undefined {
    return isEachPlayerRef(ref) ? ctx.latent.eachPlayer : undefined;
}

/** Issue #5162 — `side`'s whole hand leaving it: the hand term's worth of
 *  it, lost by that player. */
function eachPlayerHandLeaves(side: EachPlayerSide): OpValue {
    const worth = side.handWorth();
    return { points: side.own ? -worth : worth, tags: ["cardAdvantage"] };
}

/** Issue #5162 — `ctx` for one side of a Differential Reading: `$each` is
 *  that side's player, so a valuer's own sign (`isSelf`) and the side's
 *  board reads (`latent.eachPlayer`) both follow it. */
function eachPlayerGrounding(
    ctx: GroundingContext,
    side: EachPlayerSide,
    namesSide: (ref: EffectPlayerRef) => boolean = isEachPlayerRef
): GroundingContext {
    return {
        ...ctx,
        isSelf: (ref, cfAssumption) =>
            namesSide(ref) ? side.own : ctx.isSelf(ref, cfAssumption),
        latent: { ...ctx.latent, eachPlayer: side },
    };
}

/** Issue #5164 — the player a standing phase trigger's script names as the
 *  one whose step it is (`phaseTrigger`'s scoped player, ADR 0049). */
function isStepPlayerRef(ref: EffectPlayerRef): boolean {
    return (
        typeof ref === "object" &&
        "ref" in ref &&
        ref.ref === "$event.activePlayerId"
    );
}

/** The Differential Reading of a standing ENGINE (ADR 0151): a
 *  an `"each"`-scope phase head trigger fires on every player's step (CR 603.2b,
 *  500.1) and acts on whichever player's step it is, so on a real board its
 *  script is valued once per player with that player as the scoped one, and
 *  the sides summed — what the engine gives its controller minus what it
 *  gives the opponent, per firing. The caller multiplies by the recurrence.
 *  A `draw` is priced off the drawing side's own board
 *  (`EachPlayerSide.drawUnits`): Howling Mine feeds the player whose next
 *  card is worth more to it — the better library, the hand the cleanup
 *  discard leaves room in.
 *
 *  A life Op is priced off the scoped player's own board too
 *  (`stepSideLife`): Karma's damage is the Swamps THAT player controls, so it
 *  hurts the side with more Swamps; a literal amount nets out to a MEASURED
 *  zero (Copper Tablet). `gate` is the trigger's CR 603.4 intervening-if,
 *  decided per side (`EachPlayerSide.stepGateHolds`): a side on whose step
 *  the trigger would do nothing reads 0 (Spiritual Sanctuary's Plains, Mask
 *  of Intolerance's four basic land types).
 *
 *  `undefined` — the engine reads nothing — when no board is attached, the
 *  script holds an Op this reading cannot attribute to the scoped player
 *  alone (`isStepSideOp`), or a side's amount could not be grounded on its
 *  board (fail-closed, ADR 0151 §1). */
export function eachStepDifferentialValue(
    script: readonly EffectOp[],
    ctx: GroundingContext,
    gate?: StepGate
): OpValue | undefined {
    const lens = ctx.latent;
    if (!lens.eachPlayerDifferential) return undefined;
    if (!isEachStepEngineScript(script)) return undefined;
    const tags = new Set<ValueTag>(["board-scaling"]);
    const points = lens.eachPlayerDifferential((side) => {
        if (gate && !side.stepGateHolds(gate)) return 0;
        const sideCtx = eachPlayerGrounding(ctx, side, isStepPlayerRef);
        let total = ZERO_OP_VALUE;
        for (let i = 0; i < script.length; i++) {
            const op = script[i];
            total = addValues(
                total,
                stepSideOpValue(op, script, side, sideCtx)
            );
        }
        const tList = total.tags;
        for (let i = 0; i < tList.length; i++) {
            const t = tList[i];
            tags.add(t);
        }
        return total.points;
    });
    if (points === undefined) return undefined;
    tags.delete("self-cost");
    return { points, tags: [...tags] };
}

/** True for a script `eachStepDifferentialValue` reads: a non-empty script
 *  whose every Op is attributable to the scoped player alone
 *  (`isStepSideOp`) — a draw, a life Op, an edict or a bounce on that
 *  player's own permanents, a discard at random from its hand, a mill — with
 *  at least one Op beyond the bare `choice` (edict, bounce) and `mayPay`
 *  ("may") that read nothing by themselves. */
export function isEachStepEngineScript(script: readonly EffectOp[]): boolean {
    return (
        script.length > 0 &&
        script.every((op) => isStepSideOp(op, script)) &&
        script.some((op) => op.op !== "choice" && op.op !== "mayPay")
    );
}

/** Issue #5575 (ADR 0151 §1) — true for a standing each-step script the
 *  representative walk must never read: it names the scoped player and
 *  holds an Op beyond the life family (gained, lost, dealt — issue #5574's).
 *  Read per side when `isEachStepEngineScript` reads it, else NOTHING: the
 *  walk would take `$event.activePlayerId` for the controller and give the
 *  engine one fixed sign on every board. */
export function isEachStepScopedScript(script: readonly EffectOp[]): boolean {
    return (
        namesStepPlayer(script) &&
        !script.every(
            (op) =>
                op.op === "gainLife" ||
                op.op === "loseLife" ||
                op.op === "dealDamage"
        )
    );
}

/** Issue #5575 — true when `node` names the scoped player anywhere, nested
 *  Ops included (Oath of Druids' `if` arm). */
function namesStepPlayer(node: unknown): boolean {
    if (Array.isArray(node)) return node.some(namesStepPlayer);
    if (node === null || typeof node !== "object") return false;
    if (isStepPlayerRef(node as EffectPlayerRef)) return true;
    return Object.values(node).some(namesStepPlayer);
}

/** One Op of a standing each-step script on one side: a draw priced off the
 *  side's library and hand, a life Op off its board, an edict's `sacrifice`
 *  off its own permanents (`sideEdictLoss`; the `choice` reads through
 *  `valueOp`), a discard at random off its hand, a bounce's `forEach` off its
 *  own permanents (`sideBounceLoss`), a mill off its library
 *  (`stepSideMill`). */
function stepSideOpValue(
    op: EffectOp,
    script: readonly EffectOp[],
    side: EachPlayerSide,
    ctx: GroundingContext
): OpValue {
    switch (op.op) {
        case "draw":
            return sideDraw(op.count as number, side, ctx);
        case "sacrifice": {
            const edict = edictChoiceFor(op, script, isStepPlayerRef);
            return edict ? sideEdictLoss(side, edict, ctx) : valueOp(op, ctx);
        }
        case "forEach": {
            const bounce = bounceChoiceFor(op, script);
            return bounce
                ? sideBounceLoss(side, bounce, ctx)
                : valueOp(op, ctx);
        }
        case "discardAtRandom":
            return stepSideRandomDiscard(op.count, side, ctx);
        case "mill":
            return stepSideMill(op.count, side);
        case "gainLife":
            return stepSideLife(op.amount, 1, side, ctx);
        case "loseLife":
            return stepSideLife(op.amount, -1, side, ctx);
        case "dealDamage":
            // CR 120.3a — damage dealt to a player causes that much life loss.
            return stepSideLife(op.amount, -1, side, ctx);
        case "addMana":
            return stepSideMana(op.mana, side, ctx);
        case "mayPay":
            // The decision binds a boolean and moves nothing: its worth is
            // the `if` arm that reads it (`stepSideMayArm`).
            return ZERO_OP_VALUE;
        case "if":
            return stepSideMayArm(op.then, side, ctx);
        case "revealUntilMatch":
            return stepSideDig(op.filter, side, ctx);
        default:
            return valueOp(op, ctx);
    }
}

/** Issue #5627 — the arm of a cost-free "may" (`mayPay` + the `if` reading
 *  its binding) on one side: the scoped player makes the choice as the
 *  ability resolves (CR 603.5) and takes the arm only when it gains by it,
 *  so the side reads the arm's worth to that player or nothing — never a
 *  loss its own player chose. */
function stepSideMayArm(
    arm: readonly EffectOp[],
    side: EachPlayerSide,
    ctx: GroundingContext
): OpValue {
    let total = ZERO_OP_VALUE;
    for (let i = 0; i < arm.length; i++) {
        const op = arm[i];
        total = addValues(total, stepSideOpValue(op, arm, side, ctx));
    }
    const chosen = side.own
        ? Math.max(0, total.points)
        : Math.min(0, total.points);
    return chosen === 0 ? ZERO_OP_VALUE : { points: chosen, tags: total.tags };
}

/** Issue #5627 — the scoped player revealing its library until a card
 *  matching `filter`, that card onto its battlefield, the rest into its
 *  graveyard (`EachPlayerSide.digUnits`): the expected landed card at the
 *  `recursion` unit the `revealUntilMatch` valuer prices a battlefield
 *  match at, less the expected milled prefix at the `mill` valuer's own
 *  per-card unit, signed by whose side it is. */
function stepSideDig(
    filter: EffectCardFilter,
    side: EachPlayerSide,
    ctx: GroundingContext
): OpValue {
    const dig = side.digUnits(filter);
    if (dig === undefined) return ZERO_OP_VALUE;
    const gain =
        priced(ctx, "recursion", dig.match) - dig.milled * MILL_PER_CARD_VALUE;
    return { points: side.own ? gain : -gain, tags: ["recursion"] };
}

/** Issue #5626 — mana added to the scoped player's pool, priced at the
 *  `addMana` valuer's own `ramp` unit for the part of it that player's hand
 *  spends (`EachPlayerSide.manaUnits`), signed by whose side it is. */
function stepSideMana(
    mana: EffectManaPool,
    side: EachPlayerSide,
    ctx: GroundingContext
): OpValue {
    const units = side.manaUnits(mana);
    return {
        points: priced(ctx, "ramp", side.own ? units : -units),
        tags: ["ramp"],
    };
}

/** Issue #5624 — the scoped player's discard at random, the count grounded
 *  on THAT player's board: its hand's mean card times the count
 *  (`EachPlayerSide.randomDiscardUnits`, CR 701.9b), priced at the `draw`
 *  valuer's own unit and lost by that player. A count the board cannot
 *  ground voids the side (`groundCount`) and reads 0 here. */
function stepSideRandomDiscard(
    count: EffectValue,
    side: EachPlayerSide,
    ctx: GroundingContext
): OpValue {
    const n = Math.max(0, side.groundCount(count, isStepPlayerRef) ?? 0);
    const units = side.randomDiscardUnits(n);
    return {
        points: priced(ctx, "cardAdvantage", side.own ? -units : units),
        tags: ["cardAdvantage"],
    };
}

/** Issue #5574 — life gained (`direction` 1) or lost (-1) by the scoped
 *  player, the amount grounded on THAT player's board with
 *  `$event.activePlayerId` bound to it, priced at `lifeSwing` and signed by
 *  whose side it is. An amount the board cannot ground voids the side
 *  (`groundCount`) and reads 0 here. */
function stepSideLife(
    amount: EffectSignedValue,
    direction: 1 | -1,
    side: EachPlayerSide,
    ctx: GroundingContext
): OpValue {
    const grounded =
        typeof amount === "object" && "negate" in amount
            ? undefined
            : side.groundCount(amount, isStepPlayerRef);
    const n = Math.max(0, grounded ?? 0);
    const signed = side.own ? direction * n : -direction * n;
    return { points: priced(ctx, "lifeSwing", signed), tags: ["lifeSwing"] };
}

/** Issue #5625 — the scoped player milling `count` cards, the count
 *  grounded on THAT player's board: the decking term it loses
 *  (`EachPlayerSide.millLoss`), signed by whose side it is. */
function stepSideMill(count: EffectValue, side: EachPlayerSide): OpValue {
    const n = Math.max(0, side.groundCount(count, isStepPlayerRef) ?? 0);
    const loss = side.millLoss(n);
    return {
        points: side.own ? -loss : loss,
        tags: ["cardAdvantage"],
    };
}

/** Issue #5164 — one side's draw of `count` cards, priced off its board at
 *  the `draw` valuer's own unit. Issue #5573 — `before`: the hand steps a
 *  one-shot body's earlier Ops took (`HandStep`); a standing engine's
 *  firing has none. */
function sideDraw(
    count: number,
    side: EachPlayerSide,
    ctx: GroundingContext,
    before?: readonly HandStep[]
): OpValue {
    const units = side.drawUnits(count, before);
    return {
        points: priced(ctx, "cardAdvantage", side.own ? units : -units),
        tags: ["cardAdvantage"],
    };
}

/** An Op of a standing each-step script the Differential Reading prices for
 *  the scoped player alone. Every Op must name the scoped player — one naming
 *  a fixed player would be counted once per side; anything else is
 *  fail-closed. The shapes, each priced off the side's own board:
 *   - a literal `draw` (CR 121.1), life gained or lost, damage to that player;
 *     a life amount may be a board count (`isStepGroundableAmount`), grounded
 *     per side.
 *   - an edict on that player's own permanents (`choice`
 *     `sacrifice-permanents` + the `sacrifice` of its picks, CR 701.21a: only
 *     a permanent's controller can sacrifice it), off
 *     `EachPlayerSide.sacrificeUnits`.
 *   - a discard at random from that player's hand (CR 701.9b), off
 *     `EachPlayerSide.randomDiscardUnits`.
 *   - that player milling cards (CR 701.17a), off its library
 *     (`EachPlayerSide.millLoss`).
 *   - mana added to that player's pool, of the CR 106.4 default lifetime, off
 *     its hand (`EachPlayerSide.manaUnits`) as mana spent in its first main
 *     phase, where every shipped shape fires (pinned by the census in
 *     `eachStepMana.bot.test.ts`).
 *   - a cost-free "may" offered to that player (`mayPay` with no `cost`) and
 *     the `if` arm reading its binding (`isStepMayArm`); that player revealing
 *     its own library until a match, the match onto its battlefield and the
 *     rest into its graveyard (`revealUntilMatch`, off
 *     `EachPlayerSide.digUnits`).
 *   - a return to hand of that player's own permanents (`choice`
 *     `choose-permanents` + a `forEach` over its picks returning each to its
 *     owner's hand), off `EachPlayerSide.bounceUnits`. */
function isStepSideOp(op: EffectOp, script: readonly EffectOp[]): boolean {
    switch (op.op) {
        case "mayPay":
            return (
                op.cost === undefined &&
                op.player !== "any-player" &&
                isStepPlayerRef(op.player)
            );
        case "if":
            return isStepMayArm(op, script);
        case "revealUntilMatch":
            return (
                isStepPlayerRef(op.player) &&
                op.match === "battlefield" &&
                op.rest === "graveyard"
            );
        case "addMana":
            return (
                op.player !== undefined &&
                isStepPlayerRef(op.player) &&
                op.persistsUntil === undefined &&
                Object.values(op.mana).every((n) => typeof n === "number")
            );
        case "choice":
            return (
                isEachPlayerEdictChoice(op, isStepPlayerRef) ||
                isStepBounceChoice(op)
            );
        case "sacrifice":
            return edictChoiceFor(op, script, isStepPlayerRef) !== undefined;
        case "forEach":
            return bounceChoiceFor(op, script) !== undefined;
        case "draw":
            return isStepPlayerRef(op.player) && typeof op.count === "number";
        case "discardAtRandom":
            return (
                isStepPlayerRef(op.player) && isStepGroundableAmount(op.count)
            );
        case "mill":
            // A bound mill feeds a later Op this reading does not price; a
            // repeating one (issue #7204) mills an unknown multiple of `count`.
            return (
                isStepPlayerRef(op.player) &&
                isStepGroundableAmount(op.count) &&
                op.bind === undefined &&
                op.bindAll === undefined &&
                op.repeatWhile === undefined
            );
        case "gainLife":
        case "loseLife":
            return (
                isStepPlayerRef(op.player) && isStepGroundableAmount(op.amount)
            );
        case "dealDamage":
            return (
                "player" in op.to &&
                isStepPlayerRef(op.to.player) &&
                isStepGroundableAmount(op.amount)
            );
        default:
            return false;
    }
}

/** Issue #5627 — an `if` with no `else` reading the binding of the script's
 *  cost-free `mayPay` offered to the scoped player, whose every arm Op is
 *  itself a step-side Op: the "may" `stepSideMayArm` reads as that player's
 *  choice. */
function isStepMayArm(
    op: Extract<EffectOp, { op: "if" }>,
    script: readonly EffectOp[]
): boolean {
    const { predicate } = op;
    if (op.else !== undefined || !("binding" in predicate)) return false;
    const offered = script.some(
        (o) =>
            o.op === "mayPay" &&
            o.bind === predicate.binding &&
            isStepSideOp(o, script)
    );
    return (
        offered &&
        op.then.length > 0 &&
        op.then.every((o) => isStepSideOp(o, op.then))
    );
}

/** Issue #5574 — an amount shape a side may ground on its own board
 *  (`EachPlayerSide.groundCount`): a literal, a `count`, a `difference` or
 *  `plus`, a Domain. Whether THIS count is groundable is the board's answer — a
 *  filter or player it cannot read voids the side. */
function isStepGroundableAmount(value: EffectSignedValue): boolean {
    return (
        typeof value === "number" ||
        "count" in value ||
        "difference" in value ||
        "plus" in value ||
        "domain" in value
    );
}

/** Issue #5162 — true for an Op of a `forEach { set: "players" }` body whose
 *  effect on `$each` the Differential Reading prices for one side alone:
 *   - read off that side's board — the whole hand leaving it (`discard`
 *     with no selection, CR 701.9; `moveZone` hand → library), an edict
 *     (`choice` `sacrifice-permanents` on `$each` + the `sacrifice` of its
 *     picks, CR 701.21a), and (issue #5573) a `draw`, literal or counted off
 *     an earlier shuffle-in's `bindCount`, into the hand the body leaves
 *     (`EachPlayerSide.drawUnits`), which also finds a whole graveyard
 *     shuffled in there by a `moveZone` graveyard → library;
 *   - or the same magnitude on every side, signed by whose it is — life
 *     gained or lost, damage to the player — which the sides net out.
 *  Every Op must name `$each`: one that names a fixed player would be counted
 *  once per side. Anything else (a draw counted off any other binding, a
 *  choice of another kind) is fail-closed. */
function isEachPlayerSideOp(op: EffectOp, body: readonly EffectOp[]): boolean {
    switch (op.op) {
        case "draw":
            return (
                isEachPlayerRef(op.player) &&
                (typeof op.count === "number" ||
                    isShuffledInCount(
                        op.count,
                        body.slice(0, body.indexOf(op))
                    ))
            );
        case "discard":
            if (op.cards) return handEdictChoiceFor(op, body) !== undefined;
            return isEachPlayerRef(op.player) && !op.filter;
        case "moveZone":
            return isWholeHandToLibrary(op) || isWholeGraveyardToLibrary(op);
        case "libraryLook":
            return op.action === "shuffle" && isEachPlayerRef(op.player);
        case "gainLife":
        case "loseLife":
            return isEachPlayerRef(op.player) && typeof op.amount === "number";
        case "dealDamage":
            return (
                "player" in op.to &&
                isEachPlayerRef(op.to.player) &&
                typeof op.amount === "number"
            );
        case "choice":
            return (
                isEachPlayerEdictChoice(op) || isEachPlayerHandEdictChoice(op)
            );
        case "sacrifice":
            return edictChoiceFor(op, body) !== undefined;
        default:
            return false;
    }
}

/** Issue #5162 — `moveZone`'s player shape moving `$each`'s whole hand into
 *  its library (Timetwister's, Winds of Change's first half) — the hand
 *  leaves exactly as a discard's does. Issue #5573 — its `bindCount` (the
 *  cards moved) is grounded per side by the walk (`EachPlayerHand`); only a
 *  `draw` may read it (`isShuffledInCount`), every other Op's count must be
 *  a literal or a board count. */
function isWholeHandToLibrary(op: Extract<EffectOp, { op: "moveZone" }>) {
    if (!("from" in op) || !("player" in op) || "cards" in op) return false;
    return (
        isEachPlayerRef(op.player) && op.from === "hand" && op.to === "library"
    );
}

/** Issue #8295 — `moveZone`'s player shape moving `$each`'s whole graveyard
 *  into its library (Timetwister's second half). */
function isWholeGraveyardToLibrary(
    op: Extract<EffectOp, { op: "moveZone" }>
): boolean {
    if (!("from" in op) || !("player" in op) || "cards" in op) return false;
    return (
        isEachPlayerRef(op.player) &&
        op.from === "graveyard" &&
        op.to === "library"
    );
}

/** Issue #5573 — true for a draw count naming the `bindCount` of a
 *  whole-hand shuffle-in among `earlier` (Winds of Change's "draws that
 *  many"). */
function isShuffledInCount(
    count: EffectValue,
    earlier: readonly EffectOp[]
): boolean {
    if (typeof count !== "object" || !("ref" in count)) return false;
    return earlier.some(
        (e) =>
            e.op === "moveZone" &&
            isWholeHandToLibrary(e) &&
            "bindCount" in e &&
            e.bindCount === count.ref
    );
}

/** Issue #5162 — a `choice` that has `$each` pick a number of its OWN
 *  battlefield permanents to sacrifice (Innocent Blood's shape). Issue #5559
 *  — the number may be computed (Balance's "the rest"), grounded per side. */
function isEachPlayerEdictChoice(
    op: EffectOp,
    namesSide: (ref: EffectPlayerRef) => boolean = isEachPlayerRef
): op is EachPlayerEdictChoice {
    return (
        isOwnZoneEachPlayerChoice(op, namesSide) &&
        op.kind === "sacrifice-permanents" &&
        op.zone === "battlefield"
    );
}

/** Issue #5559 — a `choice` that has `$each` pick a number of cards from its
 *  OWN hand to discard (Balance's hand step), any card of it. */
function isEachPlayerHandEdictChoice(
    op: EffectOp
): op is EachPlayerEdictChoice {
    return (
        isOwnZoneEachPlayerChoice(op) &&
        op.kind === "discard-hand" &&
        op.zone === "hand" &&
        op.filter === undefined
    );
}

/** The shape both edict choices share: `$each` (or, issue #5575, the side
 *  `namesSide` names) picks an exact number of members of its own zone, with
 *  no narrowing this reading cannot follow. */
function isOwnZoneEachPlayerChoice(
    op: EffectOp,
    namesSide: (ref: EffectPlayerRef) => boolean = isEachPlayerRef
): op is EachPlayerEdictChoice {
    return (
        op.op === "choice" &&
        namesSide(op.player) &&
        op.zoneOwnerId === undefined &&
        op.allControllers === undefined &&
        op.candidates === undefined &&
        op.superlative === undefined &&
        op.categories === undefined &&
        op.bindOther === undefined &&
        !isChoiceCountRange(op.count)
    );
}

type EachPlayerEdictChoice = Extract<EffectOp, { op: "choice" }> & {
    count: EffectValue;
};

/** Issue #5559 — the hand edict `choice` of `body` whose picks `op`
 *  discards, if any. */
function handEdictChoiceFor(
    op: Extract<EffectOp, { op: "discard" }>,
    body: readonly EffectOp[]
): EachPlayerEdictChoice | undefined {
    const ref = op.cards;
    if (!ref || op.filter || !isEachPlayerRef(op.player)) return undefined;
    for (let i = 0; i < body.length; i++) {
        const e = body[i];
        if (isEachPlayerHandEdictChoice(e) && e.bind === ref.ref) return e;
    }
    return undefined;
}

/** The edict `choice` of `body` whose picks `op` sacrifices, if any. */
function edictChoiceFor(
    op: Extract<EffectOp, { op: "sacrifice" }>,
    body: readonly EffectOp[],
    namesSide: (ref: EffectPlayerRef) => boolean = isEachPlayerRef
): EachPlayerEdictChoice | undefined {
    const ref = op.permanents;
    if (!ref || op.target) return undefined;
    for (let i = 0; i < body.length; i++) {
        const e = body[i];
        if (isEachPlayerEdictChoice(e, namesSide) && e.bind === ref.ref) {
            return e;
        }
    }
    return undefined;
}

/** Issue #5628 — a `choice` that has the scoped player pick an exact number
 *  of its OWN battlefield permanents (Sunken Hope's shape); what the picks
 *  undergo is the `forEach` that reads them (`bounceChoiceFor`). */
function isStepBounceChoice(op: EffectOp): op is EachPlayerEdictChoice {
    return (
        isOwnZoneEachPlayerChoice(op, isStepPlayerRef) &&
        op.kind === "choose-permanents" &&
        op.zone === "battlefield" &&
        op.bind !== undefined
    );
}

/** Issue #5628 — the bounce `choice` of `script` whose picks `op` returns,
 *  each to its owner's hand (CR 400.3), if any. */
function bounceChoiceFor(
    op: Extract<EffectOp, { op: "forEach" }>,
    script: readonly EffectOp[]
): EachPlayerEdictChoice | undefined {
    const select = op.select;
    if (select.set !== "bound") return undefined;
    if (op.effects.length !== 1 || !isEachReturnedToHand(op.effects[0])) {
        return undefined;
    }
    for (let i = 0; i < script.length; i++) {
        const e = script[i];
        if (isStepBounceChoice(e) && e.bind === select.ref) return e;
    }
    return undefined;
}

/** issue #1964 — true for a BARE ref selector (`{ ref: string }`) that
 *  resolves, via `ctx.isSourceBattlefieldRef` (extended per-call by
 *  `withCapturedSourceAliases` below), to the ability's own BATTLEFIELD
 *  source. Deliberately narrower than "not an announced target": an
 *  announced `{ target: n }` slot (`isAnnouncedTarget`) lacks a `ref` key and
 *  is excluded structurally, as are the positional-graveyard
 *  (`EffectZonePositionSelector`) and exiled-with-source selector shapes
 *  (neither carries `ref` either) — a `forEach`-bound `$each` or a
 *  `choice`-bound picks ref also fails `isSourceBattlefieldRef` (they name
 *  something OTHER than the resolving source). */
function isSourceBattlefieldRefSelector(
    sel: object,
    ctx: GroundingContext
): boolean {
    return "ref" in sel && ctx.isSourceBattlefieldRef(sel as EffectRef);
}

/** issue #1964 — extends `ctx.isSourceBattlefieldRef` so bound names a
 *  `delayedTrigger`/`reflexiveTrigger`'s own `capture` map aliases FROM an
 *  already-recognized battlefield-source ref also test true in the nested
 *  body. Dash's delayed return captures `$self: { ref: "$source" }`
 *  (`convex/cards/abilities/dash.ts`) and its nested body only ever names
 *  `{ ref: "$self" }` — a valuer that recognizes only the literal string
 *  `"$source"` never fires for that shape, which is exactly why the bug
 *  survived: the recursion (`delayedTrigger`'s own valuer, below) walks the
 *  nested script under the SAME ctx unless a caller augments it here.
 *  Pure passthrough (returns `ctx` itself) when no capture source aliases the
 *  battlefield source — an announced `{ target: n }` capture, a list-select,
 *  or a literal string all keep the outer ctx's answer unchanged. */
function withCapturedSourceAliases(
    ctx: GroundingContext,
    capture: Record<string, EffectCaptureSource> | undefined
): GroundingContext {
    if (!capture) return ctx;
    const aliasNames = new Set<string>();
    const entries2 = Object.entries(capture);
    for (let i = 0; i < entries2.length; i++) {
        const [name, source] = entries2[i];
        if (
            typeof source === "object" &&
            source !== null &&
            "ref" in source &&
            ctx.isSourceBattlefieldRef(source)
        ) {
            aliasNames.add(name);
        }
    }
    if (aliasNames.size === 0) return ctx;
    return {
        ...ctx,
        isSourceBattlefieldRef: (ref) =>
            aliasNames.has(ref.ref) || ctx.isSourceBattlefieldRef(ref),
    };
}

/** issue #3292 — extends a walk's `ScriptScope` with the binding an Op creates,
 *  called by `valueEffectScript` before each Op is valued so a later Op reads
 *  what the earlier ones bound.
 *
 *  Only one binding matters today: a `choice` Op with a `bind` whose `player`
 *  is the LITERAL `"controller"`. The literal is the whole test on purpose —
 *  `ctx.isSelf` is the wrong instrument here, because it answers a
 *  DECISION-NODE question with an assumption for the ambiguous shapes, and
 *  context-free it reports `true` for ANY opaque `{ ref }` player. That would
 *  sign Innocent Blood's and Razing Snidd's `{ ref: "$each" }` and Mana
 *  Vortex's / Destructive Flow's / Keldon Twilight's
 *  `{ ref: "$event.activePlayerId" }` as the caster's own cost — inverting
 *  five genuinely symmetric or opponent-side edicts to fix nine
 *  controller-chosen ones. Everything the walk cannot attribute to the
 *  controller by NAME keeps the edict value.
 *
 *  Zone-agnostic: Flash binds a HAND card (`zone: "hand"`) that a later
 *  `moveZone` puts onto the battlefield before the `sacrifice` reads the same
 *  binding, so keying on `zone: "battlefield"` would miss the card that
 *  surfaced the bug.
 *
 *  Also binds a `coinFlipSeries`' win probability (issue #4470) — see
 *  `ScriptScope`'s own doc comment — which needs `ctx` (to ground the
 *  series' `count`) where the picks binding above needs none, hence the
 *  extra parameter this function takes over its pre-#4470 shape. */
function withBindingsOf(
    scope: ScriptScope,
    op: EffectOp,
    ctx: GroundingContext
): ScriptScope {
    if (op.op === "coinFlipSeries") {
        return withCoinFlipSeriesWinProbability(scope, op, ctx);
    }
    const swept = namedSweepOf(op);
    if (swept !== undefined) {
        return {
            ...scope,
            namedSweeps: new Map(scope.namedSweeps).set(
                swept.name,
                swept.select
            ),
        };
    }
    const ownPermanents = ownPermanentsBoundBy(op);
    if (ownPermanents.length > 0)
        return ownPermanents.reduce(withOwnPermanent, scope);
    if (op.op === "counter" && op.bindSource !== undefined) {
        return {
            ...scope,
            counteredSourceBindings: new Set([
                ...scope.counteredSourceBindings,
                op.bindSource,
            ]),
        };
    }
    if (op.op !== "choice" || !op.bind || op.player !== "controller") {
        return scope;
    }
    // WHOSE permanents the pick ranges over is a second question, and the
    // chooser alone does not answer it (PR #3298 review). `zoneOwnerId`
    // (issue #920) points the pick at ANOTHER player's zone — "the opponent's
    // permanent, chosen by me", which is removal, not a cost — and
    // `candidates` narrows it to an already-known set whose membership this
    // walk cannot read. No shipped card sets either on a controller-chosen
    // sacrifice today, so both clauses are latent guards: they keep the edict
    // value rather than guessing, which is the same fail-open the
    // unattributable chooser shapes get.
    if (op.zoneOwnerId !== undefined && op.zoneOwnerId !== "controller") {
        return scope;
    }
    if (op.candidates !== undefined) return scope;
    return withOwnSacrificePool(withControllerChosenPick(scope, op.bind), op);
}

/** The filter and count of a controller-chosen sacrifice of the controller's
 *  own permanents (`ScriptScope.ownSacrificePools`). */
type OwnSacrificePool = {
    readonly filter: EffectCardFilter | undefined;
    readonly count: number;
};

/** Records `op`'s pool when it is a `sacrifice-permanents` pick of the
 *  controller's own battlefield at a literal count, and nothing narrows the
 *  pool past its filter (a superlative, every controller's battlefield, a
 *  category split). `scope` itself otherwise. */
function withOwnSacrificePool(
    scope: ScriptScope,
    op: OpOf<"choice">
): ScriptScope {
    if (
        op.bind === undefined ||
        op.kind !== "sacrifice-permanents" ||
        op.zone !== "battlefield" ||
        typeof op.count !== "number" ||
        op.allControllers !== undefined ||
        op.superlative !== undefined ||
        op.categories !== undefined
    ) {
        return scope;
    }
    const pools = new Map(scope.ownSacrificePools);
    pools.set(op.bind, { filter: op.filter, count: op.count });
    return { ...scope, ownSacrificePools: pools };
}

/** Every name an Op leaves bound to permanents it put onto its controller's
 *  battlefield: `ownPermanentBoundBy`'s single one, and a token creation's
 *  `bindAll` pile, which outlives the `forEach` it is made in (issue #14789,
 *  Kindred Charge) and so is read through one. */
function ownPermanentsBoundBy(op: EffectOp): string[] {
    const single = ownPermanentBoundBy(op);
    const piles = ownPilesBoundBy(op);
    return single === undefined ? piles : [single, ...piles];
}

function ownPilesBoundBy(op: EffectOp): string[] {
    if (op.op === "forEach") return op.effects.flatMap(ownPilesBoundBy);
    return (op.op === "createToken" || op.op === "createTokenCopy") &&
        op.controller === "controller" &&
        op.bindAll !== undefined
        ? [op.bindAll]
        : [];
}

/** The scope a `forEach` body is walked in: `$each` is the script's own
 *  permanent exactly when the set iterated is a pile of them. */
function withEachMember(
    scope: ScriptScope,
    select: EffectForEachSelector
): ScriptScope {
    if (select.set === "bound" && scope.ownPermanents.has(select.ref)) {
        return withOwnPermanent(scope, "$each");
    }
    if (!scope.ownPermanents.has("$each")) return scope;
    const ownPermanents = new Set(scope.ownPermanents);
    ownPermanents.delete("$each");
    return { ...scope, ownPermanents };
}

/** The name an Op binds to a permanent it just put onto its controller's
 *  battlefield, or `undefined` when it binds none or the walk cannot attribute
 *  it. A token names its controller outright; a `moveZone` either names one, or
 *  leaves the card to enter under its owner, which is the caster only for a
 *  card named as the caster's own: `$source`, or a selector over the
 *  controller's zone. An announced slot may be anyone's card, and an
 *  unattributable shape keeps the removal price, as `withBindingsOf` does for
 *  an unattributable chooser. */
function ownPermanentBoundBy(op: EffectOp): string | undefined {
    if (op.op === "createToken" || op.op === "createTokenCopy") {
        return op.controller === "controller" ? op.bind : undefined;
    }
    if (op.op !== "moveZone" || !("bind" in op) || op.to !== "battlefield") {
        return undefined;
    }
    if ("controller" in op && op.controller !== undefined) {
        return op.controller === "controller" ? op.bind : undefined;
    }
    if ("cards" in op) return op.player === "controller" ? op.bind : undefined;
    const target: object = op.target;
    const namedOwn =
        ("ref" in target && target.ref === "$source") ||
        ("position" in target &&
            "player" in target &&
            target.player === "controller");
    return namedOwn ? op.bind : undefined;
}

function withTemporaryExile(scope: ScriptScope, name: string): ScriptScope {
    if (scope.temporaryExiles.has(name)) return scope;
    return {
        ...scope,
        temporaryExiles: new Set([...scope.temporaryExiles, name]),
    };
}

/** Records `op`'s binding as a temporary exile when `op` exiles another
 *  player's permanent and `blinked` (the script's `blinkReturnedBindings`)
 *  says a delayed trigger of the same script returns it. An exile of the
 *  script's own permanent keeps its own price (`OWN_PERMANENT_REMOVED`). */
function withTemporaryExiles(
    scope: ScriptScope,
    op: EffectOp,
    ctx: GroundingContext,
    blinked: ReadonlySet<string>
): ScriptScope {
    if (op.op !== "exile" || op.bind === undefined || !blinked.has(op.bind))
        return scope;
    if (namesOwnPermanent(op.target, ctx, scope)) return scope;
    return withTemporaryExile(scope, op.bind);
}

function withOwnPermanent(scope: ScriptScope, name: string): ScriptScope {
    if (scope.ownPermanents.has(name)) return scope;
    return { ...scope, ownPermanents: new Set([...scope.ownPermanents, name]) };
}

/** True when a selector names a permanent of the script's own: its battlefield
 *  source (through a captured alias too), or one the script itself put onto
 *  the battlefield. An announced slot is never one: the chooser may name
 *  anyone's permanent, and it stays priced as removal. */
function namesOwnPermanent(
    sel: object,
    ctx: GroundingContext,
    scope: ScriptScope
): boolean {
    if (!("ref" in sel) || typeof sel.ref !== "string") return false;
    return (
        isSourceBattlefieldRefSelector(sel, ctx) ||
        scope.ownPermanents.has(sel.ref)
    );
}

/** Records the name a `choice` binds when only land cards pass its filter
 *  (`filtersLands`): what a later `moveZone` of the pick puts in is a land. */
function withLandPick(scope: ScriptScope, op: EffectOp): ScriptScope {
    if (op.op !== "choice" || !op.bind || !filtersLands(op.filter)) {
        return scope;
    }
    return { ...scope, landPicks: new Set([...scope.landPicks, op.bind]) };
}

/** Adds one attributed binding name, returning `scope` itself when it is
 *  already there (the set is additive — a script never un-binds a name, and
 *  `validate.ts` rejects re-declaring one within a scope). */
function withControllerChosenPick(
    scope: ScriptScope,
    name: string
): ScriptScope {
    if (scope.controllerChosenPicks.has(name)) return scope;
    return {
        ...scope,
        controllerChosenPicks: new Set([...scope.controllerChosenPicks, name]),
    };
}

/** issue #4470 — binds a `coinFlipSeries`' win probability (see
 *  `ScriptScope`'s doc comment) as it is walked. No-op without a `bindLosses`
 *  (nothing later can read it back) or without a `count` (an unbounded
 *  "flip until you lose" series has no flip-count to ground a probability
 *  from — no shipped card needs that case, so it keeps the pre-#4470 "no
 *  opinion" default rather than guessing). */
function withCoinFlipSeriesWinProbability(
    scope: ScriptScope,
    op: OpOf<"coinFlipSeries">,
    ctx: GroundingContext
): ScriptScope {
    if (!op.bindLosses || op.count === undefined) return scope;
    const { amount } = ctx.value(op.count);
    const probability = Math.pow(0.5, Math.max(0, amount));
    return {
        ...scope,
        coinFlipSeriesWinProbability: new Map(
            scope.coinFlipSeriesWinProbability
        ).set(op.bindLosses, probability),
    };
}

/** How much of an Op's worth survives when it reads a `counter`'s
 *  `bindSource` binding (issue #5044): that binding is written only when the
 *  countered object is a permanent's ability (CR 113.7a), and a countered spell
 *  binds nothing, so the Op is skipped (CR 608.2b). A card in hand is read
 *  before its stack object exists, and the counter is announced against a
 *  spell as often as against an ability, so even odds is the honest
 *  expectation — the same reading `UNDECIDED_SELF_GATE_WEIGHT`
 *  (`cardScriptValue.ts`) gives a binary the reader has not yet decided. Pricing the rider as certain is what
 *  kept a held "counter, then destroy its source, draw" card out-priced by
 *  every cast: the hand term counted a destroy that a countered spell never
 *  delivers. */
const CONTINGENT_BINDING_WEIGHT = 0.5;

/** The weight {@link CONTINGENT_BINDING_WEIGHT} when `op` selects its victim
 *  through a `counter`'s `bindSource` name, else 1. Structural, matching the
 *  `{ ref }` shape rather than any card. */
function contingentBindingWeight(op: EffectOp, scope: ScriptScope): number {
    if (scope.counteredSourceBindings.size === 0) return 1;
    const target = (op as { target?: unknown }).target;
    if (typeof target !== "object" || target === null || !("ref" in target)) {
        return 1;
    }
    return typeof target.ref === "string" &&
        scope.counteredSourceBindings.has(target.ref)
        ? CONTINGENT_BINDING_WEIGHT
        : 1;
}

/** A gated "you win the game" (CR 104.2b) is the one `then`-branch Op the
 *  "assume the effect happens" reading must not assume: its value is the
 *  `WIN_GAME_VALUE` sentinel, so assuming it prices every card carrying it at
 *  the latent cap, an ETB-borne one spends that cap on entering, and the card
 *  is never cast while the predicate is false (issue #5045). The win needs no
 *  latent proxy — when the predicate holds, the search resolves the real
 *  `if` through the GRE and `evaluate` scores the resulting `gameOver`. The
 *  rest of the branch keeps the default certain reading. Only the `if`
 *  construct is covered: a win gated by a triggered ability's own
 *  `condition` is read on the trigger path, not here.
 *
 *  A gated LOSS (CR 104.3e, the Pact's "If you don't, you lose the game") is
 *  the same sentinel with the sign flipped: assumed certain, it prices the
 *  card at minus the sentinel and the Bot never casts it, although the loss
 *  only happens if the upkeep payment is declined. Stripped for the same
 *  reason — when the predicate holds, the search scores the real `gameOver`. */
function withoutConditionalGameEnd(branch: readonly EffectOp[]): EffectOp[] {
    return branch.filter((o) => o.op !== "winGame" && o.op !== "loseGame");
}

/** issue #4470 — does `predicate` read as "this `coinFlipSeries` landed at
 *  ZERO losses" (CR 705.2's "if you win all the flips"), and if so, at what
 *  probability? Matches on OP SHAPE plus a scope-tracked binding NAME, never a
 *  card identity: a comparison predicate naming a bound `coinFlipSeries`
 *  losses ref, less than the literal `1`, on either side. `undefined` for
 *  every other predicate (every `if` that isn't this shape keeps valuing its
 *  `then` branch as certain — the pre-#4470 default, unchanged).
 *
 *  Only `lt 1` / its mirror `gt 1` are checked — an `eq`/`le`/`ge` comparand
 *  of the literal `0` is the same claim ("losses is at most zero") but
 *  `validate.ts`'s `isEffectValue` (`isPositiveInt`) rejects a bare `0`
 *  operand outright, so no script can ever carry that shape to reach here. */
function coinFlipSeriesWinProbabilityFor(
    predicate: EffectPredicate,
    scope: ScriptScope
): number | undefined {
    if (
        !("op" in predicate) ||
        !("left" in predicate) ||
        !("right" in predicate)
    ) {
        return undefined;
    }
    const { left, op, right } = predicate;
    // `losses lt 1`.
    const lossesRefLeft = coinFlipLossesRef(left, scope);
    if (lossesRefLeft !== undefined && op === "lt" && right === 1) {
        return lossesRefLeft;
    }
    // `1 gt losses` — the mirror image.
    const lossesRefRight = coinFlipLossesRef(right, scope);
    if (lossesRefRight !== undefined && op === "gt" && left === 1) {
        return lossesRefRight;
    }
    return undefined;
}

/** The bound win-probability for `v`'s `{ ref }` name, when `v` is a bare
 *  ref AND that name is a `coinFlipSeries`' tracked `bindLosses` — else
 *  `undefined`, structurally, so a numeric literal or an unrelated ref never
 *  matches. */
function coinFlipLossesRef(
    v: EffectValue,
    scope: ScriptScope
): number | undefined {
    if (typeof v !== "object" || v === null || !("ref" in v)) return undefined;
    return scope.coinFlipSeriesWinProbability.get(v.ref);
}

/** issue #3292 — the scope twin of `withCapturedSourceAliases` (PR #3298
 *  review). A `delayedTrigger`/`reflexiveTrigger` body starts from a fresh
 *  scope because `capture` keys are its ONLY initial bindings — but a capture
 *  whose SOURCE is an attributed ref carries the attribution across with it,
 *  exactly as one whose source is `{ ref: "$source" }` carries the
 *  battlefield-source fact. Without this seeding, a reflexive body written as
 *  `capture: { $s: { ref: "$picked" } }` + `sacrifice { permanents: { ref:
 *  "$s" } }` keeps the edict value, and Unearth's `capture: { $self: { ref:
 *  "$returned" } }` + `exile $self` the removal price: the same mis-sign, one
 *  level down. Pure passthrough when no capture aliases an attributed name. */
function withCapturedScopeAliases(
    scope: ScriptScope,
    capture: Record<string, EffectCaptureSource> | undefined
): ScriptScope {
    if (!capture) return EMPTY_SCRIPT_SCOPE;
    let seeded = EMPTY_SCRIPT_SCOPE;
    const entries2 = Object.entries(capture);
    for (let i = 0; i < entries2.length; i++) {
        const [name, source] = entries2[i];
        if (
            typeof source === "object" &&
            source !== null &&
            "select" in source &&
            source.select.set === "bound" &&
            scope.ownPermanents.has(source.select.ref)
        ) {
            seeded = withOwnPermanent(seeded, name);
        }
        if (
            typeof source === "object" &&
            source !== null &&
            "ref" in source &&
            typeof source.ref === "string"
        ) {
            if (scope.controllerChosenPicks.has(source.ref)) {
                seeded = withControllerChosenPick(seeded, name);
            }
            if (scope.ownPermanents.has(source.ref)) {
                seeded = withOwnPermanent(seeded, name);
            }
            if (scope.temporaryExiles.has(source.ref)) {
                seeded = withTemporaryExile(seeded, name);
            }
        }
    }
    return seeded;
}

/** What a controller-chosen sacrifice of `picks` costs its controller: the
 *  board reading of an ETB Ability's lens (`LatentLens.ownSacrificeUnits`),
 *  at the `destroy` completeness an edict's own side takes (CR 701.21a — the
 *  controller gives up its cheapest), else the flat `SAC_SELF_COST`. The flat
 *  cost priced the creature an ETB sacrifice takes well under that
 *  creature's board worth, so such a card read as worth more held than cast. */
function ownSacrificeCost(
    picks: EffectRef,
    ctx: GroundingContext,
    scope: ScriptScope
): number {
    const pool = scope.ownSacrificePools.get(picks.ref);
    const units =
        pool && ctx.latent.ownSacrificeUnits?.(pool.filter, pool.count);
    if (units === undefined) return SAC_SELF_COST;
    return -pricedFraction(
        ctx,
        "boardRemoval",
        REMOVAL_COMPLETENESS.destroy,
        units
    );
}

/** issue #3292 — true when a `sacrifice`'s bare picks ref names a binding this
 *  walk attributed to a controller-owned `choice`. An announced target slot
 *  never reaches here at all: it takes the valuer's `target` branch, and
 *  `permanents` is typed `EffectRef` — a bare `{ ref }` — so there is no
 *  announced shape to exclude. */
function isControllerChosenPicksRef(
    ref: EffectRef,
    scope: ScriptScope
): boolean {
    return scope.controllerChosenPicks.has(ref.ref);
}

// -------------------------------------------------------------------------
// Charter-Op valuers (issue #1426). Each is small and reads ONLY the Op shape
// through the grounding context — never live state directly, so the same
// function serves both grounding modes.
// -------------------------------------------------------------------------

const dealDamage: Valuer<"dealDamage"> = (op, ctx) => {
    const { amount, scaling } = ctx.value(op.amount);
    // A card's own damage to an OBJECT (creature/planeswalker/battle) is,
    // from its caster's POV, always aimed at a threat — an object can't be
    // "the caster" the way a player ref can.
    const toPlayer = "player" in op.to;
    if (!toPlayer) {
        const tags: ValueTag[] = tagScaling(scaling, "damage");
        if (isAnnouncedTarget(op.to)) tags.push("targeted");
        // Issue #5014 — an ETB Ability's damage on a board with no legal
        // permanent victim can only reach the face: a life swing, not removal.
        const slot = announcedSlot(op.to);
        const faceOnly =
            slot !== undefined && ctx.latent.faceOnly?.(slot) === true;
        return {
            points: priced(ctx, faceOnly ? "lifeSwing" : "damage", amount),
            tags,
        };
    }
    const playerRef = (op.to as { player: EffectPlayerRef }).player;
    // Issue #1521 — a player-directed damage Op is NOT always aimed at the
    // opponent: recoil/symmetric riders (Fire and Brimstone's "4 damage to
    // you", Brothers of Fire's activated ability) name `"controller"` as a
    // genuine self-cost, and an Earthquake/Flame Rift-style effect names the
    // `$each` forEach-over-players iteration variable, which hits everyone
    // (net neutral — see `isEachPlayerRef`).
    // Damage dealt to a player causes that player to lose that much life: a
    // player-directed point is a life point (`lifeSwing`, the price
    // `loseLife` pays and the leaf's life term realises), never the `damage`
    // price a point aimed at a creature earns by what it kills.
    const tags: ValueTag[] = tagScaling(scaling, "lifeSwing");
    if (isEachPlayerRef(playerRef)) {
        return { points: 0, tags };
    }
    // Issue #1548 — `ctx.isSelf` can't disambiguate an opaque/BOUND player
    // ref (`{ ref: "$slain.controller" }`, Agonizing Demise / Collapsing
    // Borders / Ankh of Mishra's upkeep trigger). Grounding's CONTEXT-FREE
    // `isSelf` (grounding.ts) treats every `{ ref }` object as self — the
    // "$source etc." branch, built for OBJECT refs (dealDamage's own `to`
    // target uses `$each`/target snapshots that way), not a bound PLAYER
    // selector — and would flip every one of these opponent-directed/
    // symmetric burns to a scored self-cost. Only the LITERAL `"controller"`
    // string is a genuine self-cost (the caster IS the resolving spell's
    // controller, CR 109.5); a bound ref names an ARBITRARY player determined
    // at resolution, so it gets the same harmful-by-default assumption
    // `loseLife`/`discard`/`mill` use for their own ambiguous player refs
    // (opponent-directed unless the ref literally names the caster).
    const self =
        typeof playerRef === "object" && "ref" in playerRef
            ? false
            : ctx.isSelf(playerRef, "opponent");
    if (self) tags.push("self-cost");
    return {
        points: priced(ctx, "lifeSwing", amount * (self ? -1 : 1)),
        tags,
    };
};

/** CR 120.3 — a no-target sweep. Each half's stake is read off its scope
 *  alone: `"opponent"` is damage aimed at the caster's opponent (+1), the
 *  caster's own side (`"controller"`) a self-cost (-1), and a scope-free half
 *  (`"each"`, or creatures with no controller) hits both sides and nets out
 *  to 0, the same symmetric reading `isEachPlayerRef` gives `$each` damage. */
function eachDamageStake(scope: "controller" | "opponent" | undefined): number {
    if (scope === "opponent") return 1;
    if (scope === "controller") return -1;
    return 0;
}

const dealDamageToEach: Valuer<"dealDamageToEach"> = (op, ctx) => {
    const { amount, scaling } = ctx.value(op.amount);
    const stake =
        (op.creatures ? eachDamageStake(op.creatures.controller) : 0) +
        (op.players
            ? eachDamageStake(op.players === "each" ? undefined : op.players)
            : 0);
    const tags: ValueTag[] = tagScaling(scaling, "damage");
    if (stake < 0) tags.push("self-cost");
    return { points: priced(ctx, "damage", amount * stake), tags };
};

const dealDamageDividedAsChosen: Valuer<"dealDamageDividedAsChosen"> = (
    op,
    ctx
) => {
    // `total` mirrors `divideAsChosen.total` (number | "X" | "X+1"). Reuse the
    // dealDamage valuer's X estimate by mapping the string forms onto the
    // `{ X: true }` EffectValue; X+1 adds one point on top.
    const { amount, scaling } =
        typeof op.total === "number"
            ? ctx.value(op.total)
            : ctx.value({ X: true });
    const total = op.total === "X+1" ? amount + 1 : amount;
    // Divided burn among announced targets — removal + reach, always targeted.
    return {
        points: priced(ctx, "damage", total),
        tags: tagScaling(scaling, "damage").concat(["targeted"]),
    };
};

/** CR 601.2d / 122.1 — the counters twin of `dealDamageDividedAsChosen`:
 *  `total` counters of one kind spread over the announced targets. Priced as
 *  the `counters` add of the whole budget (a split changes who gets them, not
 *  how many), with `total` read through the same X mapping. */
const distributeCountersAsChosen: Valuer<"distributeCountersAsChosen"> = (
    op,
    ctx
) => {
    const { amount, scaling } =
        typeof op.total === "number"
            ? ctx.value(op.total)
            : ctx.value({ X: true });
    const total = op.total === "X+1" ? amount + 1 : amount;
    const pt = parsePtCounter(op.counter);
    if (pt) {
        const net = pt.power + pt.toughness;
        const feature: Feature = net >= 0 ? "pump" : "boardRemoval";
        // Each target's share is its own placement event; the split is not
        // announced yet, so the whole budget is asked as one. Exact for a
        // multiplier, the one-target reading of an additive "plus one".
        const placed = placedPtCounters(ctx, op.counter, net >= 0, total);
        return {
            points: priced(ctx, "pump", Math.abs(net) * placed),
            tags: tagScaling(scaling, feature).concat(["targeted"]),
        };
    }
    return {
        points: priced(ctx, "pump", total),
        tags: tagScaling(scaling, "pump").concat(["targeted"]),
    };
};

const draw: Valuer<"draw"> = (op, ctx) => {
    const { amount, scaling } = ctx.value(op.count);
    // "you draw" (self) is card advantage; "target player draws" as a downside
    // (opponent) is negative.
    const self = ctx.isSelf(op.player, "self");
    const points = priced(ctx, "cardAdvantage", amount * (self ? 1 : -1));
    return { points, tags: tagScaling(scaling, "cardAdvantage") };
};

// CR 400.11b — a Wish puts one card its player owns from outside the game
// into their hand: one card of advantage, like `draw` 1 (the pick is the
// best matching card, so never worse than a blind draw). The pool is hidden
// at scoring time, so whether it holds a match is unknowable here — the
// Op is priced at its yield when it finds one.
const bringFromOutsideGame: Valuer<"bringFromOutsideGame"> = (op, ctx) => ({
    points: priced(
        ctx,
        "cardAdvantage",
        ctx.isSelf(op.player, "self") ? 1 : -1
    ),
    tags: ["cardAdvantage"],
});

const gainLife: Valuer<"gainLife"> = (op, ctx) => {
    const { amount, scaling } = ctx.value(op.amount);
    const self = ctx.isSelf(op.player, "self");
    return {
        points: priced(ctx, "lifeSwing", amount * (self ? 1 : -1)),
        tags: tagScaling(scaling, "lifeSwing"),
    };
};

const loseLife: Valuer<"loseLife"> = (op, ctx) => {
    const { amount: signed, scaling } = ctx.signedValue(op.amount);
    // CR 107.1b — an amount below zero loses nothing.
    const amount = Math.max(0, signed);
    // Life loss is aimed at the opponent by default (a drain); the caster
    // paying life themselves is a cost.
    const self = ctx.isSelf(op.player, "opponent");
    const tags = tagScaling(scaling, "lifeSwing");
    if (self) tags.push("self-cost");
    return { points: priced(ctx, "lifeSwing", amount * (self ? -1 : 1)), tags };
};

// Removing a permanent of the script's own is a cost whatever the verb, priced
// as `sacrifice` prices its own: a delayed "exile it" and Sneak Attack's delayed
// "sacrifice it" take the same body off the same board.
const OWN_PERMANENT_REMOVED: OpValue = {
    points: SAC_SELF_COST,
    tags: ["boardRemoval", "self-cost"],
};

// Issue #3398 — the point of the whole ticket: what a `destroy` is worth is
// what it destroys. One fitted `boardRemoval` unit price times the units the
// board's best legal victim is actually worth, so this Op prices Stone Rain
// against three Forests, against a Shivan Dragon and against an empty board
// as three different numbers from one weight.
const destroy: Valuer<"destroy"> = (op, ctx, scope) =>
    namesOwnPermanent(op.target, ctx, scope)
        ? OWN_PERMANENT_REMOVED
        : {
              points: pricedFraction(
                  ctx,
                  "boardRemoval",
                  REMOVAL_COMPLETENESS.destroy,
                  victimUnitsFor(op.target, ctx)
              ),
              tags: isAnnouncedTarget(op.target)
                  ? ["boardRemoval", "targeted"]
                  : ["boardRemoval", "board-scaling"],
          };

const exile: Valuer<"exile"> = (op, ctx, scope) =>
    namesOwnPermanent(op.target, ctx, scope)
        ? OWN_PERMANENT_REMOVED
        : op.bind !== undefined && scope.temporaryExiles.has(op.bind)
          ? temporaryExileValue(op.target, ctx)
          : {
                points: pricedFraction(
                    ctx,
                    "boardRemoval",
                    REMOVAL_COMPLETENESS.exile,
                    victimUnitsFor(op.target, ctx)
                ),
                tags: isAnnouncedTarget(op.target)
                    ? ["boardRemoval", "targeted"]
                    : ["boardRemoval", "board-scaling"],
            };

/** CR 603.7a — an exile of another player's permanent that the same
 *  script's delayed trigger returns at a phase boundary ("Return that card to
 *  the battlefield under its owner's control at the beginning of the next end
 *  step"). The victim is off the board only until then: the tempo a bounce
 *  takes, priced as one (`RETURN_COMPLETENESS.hand`), never as an answer. */
function temporaryExileValue(sel: object, ctx: GroundingContext): OpValue {
    return {
        points: pricedFraction(
            ctx,
            "tempo",
            RETURN_COMPLETENESS.hand,
            victimUnitsFor(sel, ctx)
        ),
        tags: isAnnouncedTarget(sel) ? ["tempo", "targeted"] : ["tempo"],
    };
}

// CR 701.65a (issue #3551) — airbending exiles the object, but its owner keeps
// the card, recastable for {2}: tempo, not a clean answer. Priced on the same
// scale as a bounce's completeness, and `victimUnitsFor` reads the slot.
const airbend: Valuer<"airbend"> = (op, ctx) => ({
    points: pricedFraction(
        ctx,
        "boardRemoval",
        STACK_DEPARTURE_COMPLETENESS.exile,
        victimUnitsFor(op.target, ctx)
    ),
    tags: isAnnouncedTarget(op.target)
        ? ["boardRemoval", "targeted"]
        : ["boardRemoval", "board-scaling"],
});

// CR 608.2 (issue #1097) — the resolving spell redirects itself from the
// graveyard to exile (Restock, Recall). Opposite sign from
// `shuffleSelfIntoLibrary`: it forfeits future graveyard recursion on THIS
// card rather than gaining any, a small downside rather than an upside.
//
// CR 702.99a — encoded, the card is instead a free cast each time its creature
// connects: at least one free cast, whatever it casts is unknown to this model.
const exileSelf: Valuer<"exileSelf"> = (op) =>
    op.encodedOn
        ? {
              points: CAST_DURING_RESOLUTION_FREE_VALUE,
              tags: tagScaling(true, "cardAdvantage"),
          }
        : { points: EXILE_SELF_VALUE, tags: [] };

// CR 603.7a / 701.13 / ADR 0028 — the exile half of the O-Ring / Banishing
// Light family removes an opponent's permanent from the board (until this
// source leaves), so for search purposes it values like `exile` removal: a
// targeted board answer. The conditional return (when the source dies) is a
// downside the AI doesn't model here — a first-order removal valuation is the
// right approximation, matching how `gainControl` values as removal despite
// its own conditional-revert caveat.
const exileWithAttachments: Valuer<"exileWithAttachments"> = (op, ctx) => ({
    points: pricedFraction(
        ctx,
        "boardRemoval",
        REMOVAL_COMPLETENESS.exile,
        victimUnitsFor(op.target, ctx)
    ),
    tags: isAnnouncedTarget(op.target)
        ? ["boardRemoval", "targeted"]
        : ["boardRemoval", "board-scaling"],
});

// The RETURN half fires on the source's own leave/untap trigger — the AI never
// proactively chooses it, and returning the exiled (opponent's) permanent is a
// wash it doesn't control. Neutral, like `armGraveyardRedirect`.
const returnExiledForSource: Valuer<"returnExiledForSource"> = () =>
    ZERO_OP_VALUE;

// CR 608.2h / 400.7 (issue #2384) — the cross-ability binding memory. Both
// halves are pure BOOKKEEPING: `captureBinding` writes a last-known-information
// row onto the source and `recallCapturedBinding` reads it back, neither moving
// a card, a life total, or a permanent. The material consequence belongs
// entirely to the Ops that read the recalled binding (Skyclave Apparition's
// `createToken`, valued by `createToken` itself), so pricing either half again
// here would double-count it.
const captureBinding: Valuer<"captureBinding"> = () => ZERO_OP_VALUE;
const recallCapturedBinding: Valuer<"recallCapturedBinding"> = () =>
    ZERO_OP_VALUE;

const counter: Valuer<"counter"> = (_op, ctx) => ({
    points: priced(ctx, "disruption"),
    tags: ["disruption", "targeted"],
});

// CR 400.7 (issue #2605) — a non-counter stack departure. Same disruption
// FAMILY as `counter`, priced by what the victim keeps, which is the only axis
// the destination changes:
//   - `library-bottom` — the spell is un-cast and the card is buried a whole
//     library away, which in practice reads as "answered" for the rest of the
//     game, so it prices AT `counter`. (Strictly it is LESS gone than a
//     graveyard — it is still drawable, and a graveyard is recursion territory
//     in either direction — but neither difference is one this valuer can see
//     from the Op alone.)
//   - `library-top` — the card survives but eats the owner's next draw, a
//     tempo-plus-card-selection tax that lands just under a clean answer;
//   - `hand` — pure TEMPO: the spell is un-cast, the mana is wasted, and the
//     card comes straight back (Reprieve). Materially it is half an answer,
//     and pricing it AT `counter` would have the bot trade a real counterspell
//     for a bounce it should keep in reserve.
const moveSpellFromStack: Valuer<"moveSpellFromStack"> = (op, ctx) => ({
    points: pricedFraction(
        ctx,
        "disruption",
        STACK_DEPARTURE_COMPLETENESS[op.destination]
    ),
    tags: ["disruption", "targeted"],
});

// CR 115.7a — redirecting a spell is a tempo/denial play: the spell still
// resolves, only against a target of the retargeting player's choosing, so it
// prices BELOW an answer (`counter`) — as a quarter of one.
const retarget: Valuer<"retarget"> = (_op, ctx) => ({
    points: pricedFraction(ctx, "disruption", { num: 1, den: 4 }),
    tags: ["disruption", "targeted"],
});

// CR 112.2 — taking a spell answers it as fully as `counter` does: its caster
// loses the card's effect. What the taker gains is the spell's own effect, which
// the spell on the board shows and this context-free valuation does not read, so
// it prices as the answer alone.
const gainControlOfSpell: Valuer<"gainControlOfSpell"> = (_op, ctx) => ({
    points: priced(ctx, "disruption"),
    tags: ["disruption", "targeted"],
});

// CR 707.10 — the copy resolves the SAME script, so its consequence is valued
// by that script's own Ops; the copy node itself carries no material.
const copyResolvingSpell: Valuer<"copyResolvingSpell"> = () => ZERO_OP_VALUE;

// CR 707.10 — the copy resolves the copied spell's OWN script, whose Ops this
// context-free valuation cannot read from the copying ability; the copy node
// itself carries no material.
const copySpell: Valuer<"copySpell"> = () => ZERO_OP_VALUE;

const mayPay: Valuer<"mayPay"> = () => {
    // A "you may pay …" / "unless its controller pays …" decision carries no
    // intrinsic material of its own — its consequence is the `if` branch that
    // reads the `$paid` binding, valued by that branch's own Ops (context-free
    // takes the effect-happens branch). The decision node itself is neutral.
    return ZERO_OP_VALUE;
};

const forage: Valuer<"forage"> = () => {
    // CR 701.61a — forage is a COST the forager pays out of their own
    // graveyard or Food, choosing the half and (for "you may") whether to pay
    // at all; its consequence is the `if` arm reading the `$foraged` binding,
    // valued by that arm's own Ops exactly as `mayPay`'s is. A context-free
    // walker cannot tell which half the board makes cheaper, and neither
    // graveyard cards nor a Food token is a term the feature basis prices, so
    // the node is an explicit ZERO on the record, not the forgotten-Op
    // fallback.
    return ZERO_OP_VALUE;
};

const payVariableMana: Valuer<"payVariableMana"> = () => {
    // CR 107.3f (issue #1701) — the amount is the PLAYER's to nominate, and its
    // floor is 0 (nominating 0 is the decline). A context-free walker has no
    // position to read, so the only magnitude it can honestly state is that
    // floor: whatever the payment buys is priced by the sibling Op that reads
    // the `$paid` binding (a `createToken` count, a `preventDamage` amount),
    // and whatever it costs is mana already in the pool, which no term on the
    // feature basis prices. An explicit ZERO entry, not the `?? ZERO_OP_VALUE`
    // fallback: the fallback is what a FORGOTTEN Op looks like, and this one is
    // a decision on the record.
    return ZERO_OP_VALUE;
};

const chooseNumber: Valuer<"chooseNumber"> = () => {
    // CR 107.1c (issue #1421) — a bare nomination moves nothing on its own:
    // it spends no resource and changes no zone, and its entire consequence is
    // the sibling Op that reads the `$n` binding back (a `destroy` filtered on
    // `manaValueEquals`, a `draw` count). A context-free walker cannot price
    // that — the magnitude belongs to the reader, which has its own valuer and
    // is walked in the same script. An explicit ZERO entry rather than the
    // `?? ZERO_OP_VALUE` fallback, for the reason the sibling above states:
    // the fallback is what a FORGOTTEN Op looks like, and this is a decision
    // on the record.
    return ZERO_OP_VALUE;
};

const bidLife: Valuer<"bidLife"> = (op, ctx) => {
    // A life bidding (issue #15477): what the controller stands to win is the
    // `if` arm reading the boolean binding (a `counter`), valued by that arm's
    // own Ops. What winning costs is life: at least the opening bid, the one
    // amount a context-free walker can state — the rival's tops are the
    // rival's to choose, and each one they make is life they pay instead.
    // Priced as `loseLife` prices a life cost of the caster's own.
    const amount = Math.max(0, op.openingBid);
    return {
        points: priced(ctx, "lifeSwing", -amount),
        tags: ["lifeSwing", "self-cost"],
    };
};

const coinFlipSeries: Valuer<"coinFlipSeries"> = () => {
    // CR 705 (issue #3813, ADR 0144) — the series only BINDS counts: it spends
    // no resource, moves no object and changes no life total. Its whole
    // consequence is the sibling Op that reads the binding back (a `draw`
    // scaled by `$flips` under an `if`), which carries its own valuer and is
    // walked in the same script — the `chooseNumber` reasoning. An explicit
    // ZERO entry, not the `?? ZERO_OP_VALUE` fallback a FORGOTTEN Op gets.
    return ZERO_OP_VALUE;
};

const sacrifice: Valuer<"sacrifice"> = (op, ctx, scope) => {
    if (op.permanents) {
        // A picks-set sacrifice signs by WHO CHOSE the picks, exactly as the
        // single-permanent branch below signs by whose permanent it is. The
        // binding attribution is walk-local (`ScriptScope`): the script itself
        // says who is picking, and a self-bounce reads the same way.
        //
        //   - bound by a `choice` whose `player` is the literal `"controller"`
        //     — the caster picks their OWN permanent, so this is a COST (Flash,
        //     Dredge, Glacial Chasm, Kjeldoran Dead, Devouring Strossus, Mold
        //     Demon, Grist, Gut, Minsc & Boo). Without the sign, Flash's
        //     trailing `if (not $paid) -> sacrifice($picked)` priced as +120
        //     removal and the bot cast it where the only reachable outcome is
        //     sacrificing its own creature for nothing.
        //   - anything else — an `"opponent"` chooser (Sheoldred's Edict,
        //     Portal to Phyrexia), an announced target player (Liliana of the
        //     Veil, Archon of Cruelty), a `{ controllerOf }` (Barrin's Spite),
        //     the `$each` / `$event.activePlayerId` symmetric shapes (Innocent
        //     Blood, Mana Vortex), or a binding this walk cannot attribute at
        //     all — keeps the edict value. The unattributable case must fail
        //     OPEN to the edict, never silently negative.
        if (isControllerChosenPicksRef(op.permanents, scope)) {
            return {
                points: ownSacrificeCost(op.permanents, ctx, scope),
                tags: ["boardRemoval", "self-cost"],
            };
        }
        // A forced sacrifice over a picks set — an edict (opponent sacrifices).
        // Discounted vs. targeted removal: the chooser keeps their best, and a
        // symmetric "each player sacrifices" also hits the caster.
        return {
            points: pricedFraction(
                ctx,
                "boardRemoval",
                REMOVAL_COMPLETENESS.edict
            ),
            tags: ["boardRemoval"],
        };
    }
    // Issue #1521 — a single-permanent sacrifice signs by WHOSE permanent it
    // is, not a blanket self-cost. `target` covers two distinct shapes
    // (CR 701.21):
    //   - an ANNOUNCED target slot (`{ target: N }`) — a legal target chosen
    //     at cast/activation time, which the target requirement may allow to
    //     be an opponent's permanent (a targeted removal effect, like
    //     `destroy`/`exile`) — value it as removal, not a cost.
    //   - a `$source`/other snapshot-bound ref (Kjeldoran Elite Guard's
    //     literal self-sac, Phantasmal Mount, a `choice`-selected own
    //     permanent) — the CASTER's own permanent, a genuine cost.
    if (op.target && isAnnouncedTarget(op.target)) {
        return {
            points: pricedFraction(
                ctx,
                "boardRemoval",
                REMOVAL_COMPLETENESS.edict,
                victimUnitsFor(op.target, ctx)
            ),
            tags: ["boardRemoval", "targeted"],
        };
    }
    return { points: SAC_SELF_COST, tags: ["boardRemoval", "self-cost"] };
};

/** Value contribution of a `moveZone` by its destination zone (issue #3398:
 *  the fitted unit price times the units the victim is worth — `victimUnits`
 *  is 1 for every non-board move, which is every zone but a battlefield
 *  departure). */
function moveZonePoints(
    to: EffectMoveZone | "library-top",
    ctx: GroundingContext,
    victimUnits: number,
    boardVictim: boolean
): { points: number; tag: Feature } {
    switch (to) {
        case "library-top":
            // A BOARD victim tucked on top of a library is removal, priced
            // exactly like the plain `"library"` tuck below — the destination
            // spelling must not flip the sign of the identical physical move
            // (issue #2713 review).
            if (boardVictim) {
                return {
                    points: pricedFraction(
                        ctx,
                        "tempo",
                        RETURN_COMPLETENESS.tuck,
                        victimUnits
                    ),
                    tag: "tempo",
                };
            }
            // Issue #2713 — the ORDERED library destination the plain
            // `"library"` tuck cannot name. Its shipped consumer (Volrath's
            // Stronghold) points it at the ACTOR'S OWN graveyard card, so the
            // move is recursion, not removal: scoring it as a tuck would price
            // a card coming back as if a card had been answered.
            return {
                points: pricedFraction(
                    ctx,
                    "recursion",
                    RETURN_COMPLETENESS.topOfLibrary,
                    victimUnits
                ),
                tag: "recursion",
            };
        case "battlefield":
            // Reanimation (graveyard → battlefield) — a body AND card
            // advantage. The victim is a GRAVEYARD card, not a board
            // permanent, so it prices at one `recursion` unit.
            //
            // `entersAs` / `entersWithCounters` (issue #2993 / #1372 — "It's an
            // enchantment", Persist's "with a -1/-1 counter on it") are
            // deliberately unread: this unit is a lump for "a card comes back
            // as a permanent", never a function of the body's P/T or type line,
            // so a modifier of that body is below its resolution. What the
            // returned permanent is worth is read off the resulting state by
            // the evaluator, which sees the counter.
            return { points: ctx.latent.weights.recursion, tag: "recursion" };
        case "hand":
            // Bounce (battlefield → hand, tempo removal) OR regrowth (graveyard
            // → hand, card advantage) — both a gain for the caster.
            return {
                points: pricedFraction(
                    ctx,
                    "tempo",
                    RETURN_COMPLETENESS.hand,
                    victimUnits
                ),
                tag: "tempo",
            };
        case "library":
        case "exile":
        case "graveyard":
            return {
                points: pricedFraction(
                    ctx,
                    "tempo",
                    RETURN_COMPLETENESS.tuck,
                    victimUnits
                ),
                tag: "tempo",
            };
    }
}

/** A `moveZone` of a set picked earlier in the script (`cards: { ref }`, the
 *  binding of a `choice`): the choice carries no value of its own, so what
 *  the pick is worth is read here, by the zones it moves between.
 *   - A SEARCH (CR 701.23a) — a library card put into a hand, onto the
 *     battlefield or on top: the card is chosen, not drawn blind, so it is the
 *     selected card `lookDistribute` prices, whatever zone it lands in.
 *   - A permanent card put from a hand onto the battlefield: it is never cast,
 *     so it is the cast it saves, one `tempo` unit. Not a land: CR 305.1, a
 *     land is played, never cast, so no cast is saved, and the extra land it
 *     is pays only while a land waits in the hand, which no context-free
 *     reading sees (an ETB read in full in hand would outprice the cast that
 *     finds no land to put).
 *  Signed by the player who gets the card — the one whose zone it moves
 *  between, or the battlefield `controller` it enters under: a search an
 *  opponent makes is theirs.
 *  Any other pair (a self-mill, an exile from a hand) is unread, as before. */
function pickedCardsMoveValue(
    op: Extract<EffectOp, { op: "moveZone"; cards: unknown }>,
    ctx: GroundingContext,
    scope: ScriptScope
): OpValue {
    // ADR 0151 — a move every player makes (`$each`, Show and Tell) is a
    // Symmetric Effect: one walk reads `$each` as the caster and cannot know
    // whom the move favours, so it reads nothing.
    if (isEachPlayerRef(op.player)) return { points: 0, tags: ["tempo"] };
    const sign = recipientSign(
        op.to === "battlefield" && op.controller !== undefined
            ? op.controller
            : op.player,
        ctx
    );
    if (
        op.from === "library" &&
        (op.to === "hand" || op.to === "battlefield" || op.to === "library-top")
    ) {
        return {
            points: sign * CARD_SELECTION_VALUE,
            tags: ["cardAdvantage"],
        };
    }
    if (
        op.from === "hand" &&
        op.to === "battlefield" &&
        !scope.landPicks.has(op.cards.ref)
    ) {
        return { points: sign * priced(ctx, "tempo"), tags: ["tempo"] };
    }
    return { points: 0, tags: ["tempo"] };
}

const moveZone: Valuer<"moveZone"> = (op, ctx, scope) => {
    // The player/from/to shape (a self-directed library/hand shuffle-in, e.g.
    // "put your hand on the bottom of your library") carries no `to` zone worth
    // scoring as removal/advantage — treat as neutral library manipulation.
    if ("cards" in op) return pickedCardsMoveValue(op, ctx, scope);
    if (!("to" in op) || !("target" in op)) {
        // Issue #5162 — `$each`'s whole hand shuffled into its library, on
        // one side of a Differential Reading: the hand leaves as a discard's.
        const side =
            "from" in op && !("cards" in op) && op.from === "hand"
                ? eachPlayerSideOf(op.player, ctx)
                : undefined;
        if (side) return eachPlayerHandLeaves(side);
        return { points: 0, tags: ["tempo"] };
    }
    // Issue #1964 — returning the ability's own BATTLEFIELD source to hand is
    // a COST (a self-bounce: board presence lost, the permanent must be
    // recast from scratch, losing summoning sickness' clock too), not the
    // generic bounce/regrowth benefit `moveZonePoints` prices for every other
    // `to: "hand"` shape. Dash (CR 702.109a) is the card that surfaced it:
    // `delayedTrigger{ capture: { $self: {ref:"$source"} }, effects: [
    // moveZone $self -> hand] }` used to score as a flat +55 "generic bounce"
    // — wrong-signed for the caster's OWN creature, and worth +95 combined
    // with the haste grant, an active incentive to dash a creature that
    // should stay on the battlefield. `isSourceBattlefieldRefSelector` is the
    // narrow discriminator: it does NOT fire for an announced `{ target: n }`
    // slot (stays priced as removal/tempo even when the chooser happens to
    // name their own permanent, mirroring `sacrifice`'s own `target` branch),
    // nor for a graveyard-zoned ability's `$source` (Master of Death, CR
    // 603.6e `zone: "graveyard"` — `withGraveyardSource` in
    // `cardScriptValue.ts` forces `isSourceBattlefieldRef` false there, so
    // "return it to your hand" keeps scoring as the card advantage it is).
    // The delayed return of a temporary exile puts back the board the exile
    // was priced as leaving only until now (`temporaryExileValue`): read as
    // a reanimation it would pay for the same exile twice.
    if (
        op.to === "battlefield" &&
        "ref" in op.target &&
        scope.temporaryExiles.has(op.target.ref)
    )
        return { points: 0, tags: ["tempo"] };
    if (op.to === "hand" && isSourceBattlefieldRefSelector(op.target, ctx)) {
        return {
            // Issue #1964 — the EXACT mirror of a bounce, one `tempo` unit
            // signed as the cost it is: losing YOUR OWN board presence (and
            // needing to recast) is never a gain. Never board-aware — the
            // victim is the ability's own source, not a chosen target.
            points: -priced(ctx, "tempo"),
            tags: ["tempo", "self-cost"],
        };
    }
    // CR 404.3 (issue #1967) — the positional graveyard shape ("the top
    // creature card of your graveyard" — Shallow Grave, Corpse Dance) needs
    // NO special case here, and the absence is deliberate rather than an
    // omission: it carries a `target`, so it passes the guard above and its
    // `to: "battlefield"` scores as one `recursion` unit like any other
    // reanimation, and `isAnnouncedTarget` already answers false for it (the
    // engine picks the card deterministically — nothing is announced, CR
    // 115), so it correctly misses the `targeted` tag. Both facts are pinned
    // by a test in `__tests__/opValuers.bot.test.ts`; the guard above must
    // stay keyed on the PRESENCE of `target`, not on it being announced, or
    // both shipped cards silently valuate at 0 and the bot never casts them.
    const { points, tag } = moveZonePoints(
        op.to,
        ctx,
        victimUnitsFor(op.target, ctx),
        // A victim the latent model can PRICE is one it found on the
        // battlefield; a graveyard/exile card has no board units and falls
        // back to the flat 1 (issue #2713).
        isBoardVictim(op.target, ctx)
    );
    const tags: ValueTag[] = [tag];
    if (isAnnouncedTarget(op.target)) tags.push("targeted");
    return { points, tags };
};

/** Whose gain an Op that hands something to a player is. CR 111.2 — "The
 *  player who creates a token is its owner. The token enters the battlefield
 *  under that player's control." A token created by a player other than the
 *  caster is THEIR board, so it prices as the caster's loss: "Its controller
 *  creates a 2/2 Bird" on a counterspell, a gift's token; a search its
 *  controller makes ("its controller may search for a basic land") the same.
 *  The `controllerOf` shape names the controller of the object the script
 *  acts on — read, like every removal's victim, as the opponent's when nothing
 *  is chosen yet; an announced player slot keeps the caster's own assumption
 *  ("target player creates", most often the caster) unless its requirement
 *  confines it to opponents, which the grounding answers
 *  (`withAnnouncedOpponents`). */
function recipientSign(ref: EffectPlayerRef, ctx: GroundingContext): 1 | -1 {
    const assumption =
        typeof ref === "object" && "controllerOf" in ref ? "opponent" : "self";
    return ctx.isSelf(ref, assumption) ? 1 : -1;
}

const createToken: Valuer<"createToken"> = (op, ctx) => {
    const { amount: count, scaling } = op.count
        ? ctx.value(op.count)
        : { amount: 1, scaling: false };
    const spec = op.token;
    const isCreatureToken = spec.types.includes("Creature");
    // CR 208.2 (issue #2384) — the token's P/T may be a full `EffectValue` (an
    // X/X sized off a ref at resolution, Skyclave Apparition's Illusion), so it
    // goes through the SAME `ctx.value` grounding `count` already uses rather
    // than being read as a bare number. A dynamic size also makes the whole
    // creation scaling: the bot must see "bigger when X is bigger", exactly as
    // it does for a scaling count.
    const p = spec.power === undefined ? undefined : ctx.value(spec.power);
    const t =
        spec.toughness === undefined ? undefined : ctx.value(spec.toughness);
    const ptScaling = (p?.scaling ?? false) || (t?.scaling ?? false);
    const per = isCreatureToken
        ? ctx.latent.weights.tokens *
          creatureValueRaw(
              Math.max(0, p?.amount ?? 0),
              Math.max(0, t?.amount ?? 0),
              spec.staticAbilities ?? []
          )
        : NONCREATURE_TOKEN_VALUE; // a utility token (Clue, Treasure) — flat presence
    // CR 614.1a / 111.2 (issue #11273) — the tokens a doubler under their
    // controller adds, asked of the board through the engine's own
    // replacement loop; with no board, the Op's own count.
    const sign = recipientSign(op.controller, ctx);
    const yielded =
        ctx.latent.tokenYield?.(sign === 1, { kind: "spec", spec }, count) ??
        count;
    return {
        points: sign * per * yielded,
        tags: tagScaling(scaling || ptScaling, "tokens"),
    };
};

// Backfilled Op (issue #1515) — the copy sibling of `createToken` above.
// Unlike `createToken`'s JSON-pure spec, `source` is a RUNTIME permanent (an
// announced target or an earlier `ref`), so the copied body's P/T/abilities
// are unknowable to this flat static model — a representative 2/2 discounted
// like a token, ALWAYS `board-scaling` regardless of `count` (the body, not
// just the count, is a floor here).
const createTokenCopy: Valuer<"createTokenCopy"> = (op, ctx) => {
    const grounded = op.count ? ctx.value(op.count) : { amount: 1 };
    const count = grounded.amount;
    // CR 707.2's "except its base power and toughness are N/N" (Eternalize,
    // issue #2339) is a STATIC, known-at-authoring-time body — score it exactly
    // rather than through the representative stat, which is only a stand-in for
    // the runtime source's unknown P/T (Dance of Many).
    const power = op.except?.basePower ?? COPY_TOKEN_REPRESENTATIVE_STAT;
    const toughness =
        op.except?.baseToughness ?? COPY_TOKEN_REPRESENTATIVE_STAT;
    const per =
        ctx.latent.weights.tokens * creatureValueRaw(power, toughness, []);
    const tags = tagScaling(true, "tokens");
    if (isAnnouncedTarget(op.source)) tags.push("targeted");
    // Issue #11273 — the doubled copies, as `createToken` reads them.
    const sign = recipientSign(op.controller, ctx);
    const yielded =
        ctx.latent.tokenYield?.(sign === 1, { kind: "copy" }, count) ?? count;
    return {
        points: sign * per * yielded,
        tags,
    };
};

// CR 707.2 / 611.2a (issue #3236) — an EXISTING permanent becomes a copy of
// another. The recipient is already on the board, so what is gained is the
// DIFFERENCE between two bodies this flat static model cannot see (both are
// runtime permanents): scored as the representative copied body, discounted
// like an animation because the recipient is not a new card, and discounted
// again when the copy lasts only until a boundary (a timed copy is `tempo`,
// exactly the tag `animate` uses for its timed form). The `additionalTypes`
// rider adds no body of its own.
const becomeCopy: Valuer<"becomeCopy"> = (op) => {
    const body = creatureValueRaw(
        op.except?.basePower ?? COPY_TOKEN_REPRESENTATIVE_STAT,
        op.except?.baseToughness ?? COPY_TOKEN_REPRESENTATIVE_STAT,
        op.except?.additionalStaticAbilities ?? []
    );
    const points =
        ANIMATE_DISCOUNT * body * (op.duration ? ANIMATE_DISCOUNT : 1);
    const tags: ValueTag[] = op.duration ? ["pump", "tempo"] : ["pump"];
    if (isAnnouncedTarget(op.target) || isAnnouncedTarget(op.source)) {
        tags.push("targeted");
    }
    return { points, tags };
};

const pump: Valuer<"pump"> = (op, ctx) => {
    const p = ctx.signedValue(op.power);
    const t = ctx.signedValue(op.toughness);
    const net = p.amount + t.amount;
    const scaling = p.scaling || t.scaling;
    // A positive pump buffs a creature (pump); a negative one shrinks it
    // (Weakness, Toxic Deluge — board removal). Either way the caster benefits,
    // so the magnitude is scored positive; the sign only picks the feature.
    const feature: Feature = net >= 0 ? "pump" : "boardRemoval";
    return {
        points: priced(ctx, "pump", Math.abs(net)),
        tags: tagScaling(scaling, feature),
    };
};

/** Parse a P/T counter type (e.g. "+1/+1", "-1/-1", "+2/+0") into signed stat
 *  deltas; returns null for a non-P/T counter (charge, loyalty, …). */
export function parsePtCounter(
    counter: string
): { power: number; toughness: number } | null {
    const m = /^([+-]\d+)\/([+-]\d+)$/.exec(counter);
    if (!m) return null;
    return { power: Number(m[1]), toughness: Number(m[2]) };
}

/** CR 614.1a / 122.1 — how many P/T counters an add of `count` actually puts
 *  on, asked of the board's counter-placement replacements (Michelangelo,
 *  Weirdness to 11's "plus one", Loading Zone's "twice"): the engine's own
 *  rewritten count, never a factor worked out here. The recipient is read
 *  the way the price reads it — a gain on the caster's own creature, a loss
 *  on the opponent's — since the target is not chosen yet. With no board,
 *  the Op's own count. */
function placedPtCounters(
    ctx: GroundingContext,
    counter: string,
    gain: boolean,
    count: number
): number {
    return ctx.latent.counterYield?.(gain, counter, count) ?? count;
}

const counters: Valuer<"counters"> = (op, ctx) => {
    const { amount: count, scaling } = ctx.value(op.count);
    const pt = parsePtCounter(op.counter);
    const sign = op.action === "add" ? 1 : -1;
    if (pt) {
        const net = (pt.power + pt.toughness) * sign;
        const feature: Feature = net >= 0 ? "pump" : "boardRemoval";
        // Removing counters puts none on: no placement replacement applies.
        const placed =
            op.action === "add"
                ? placedPtCounters(ctx, op.counter, net >= 0, count)
                : count;
        return {
            points: priced(ctx, "pump", Math.abs(net) * placed),
            tags: tagScaling(scaling, feature),
        };
    }
    // A non-P/T counter (charge, fade, …) — a small, resource-ish contribution,
    // at the Op's own count: its recipient may be any permanent, and the
    // placement probe stands in a creature.
    return {
        points: priced(ctx, "pump", count * sign),
        tags: tagScaling(scaling, "pump"),
    };
};

/** CR 122.1 (issue #14340) — one counter of a kind picked on resolution. The
 *  kinds are board state this valuer is never handed, so the static read is
 *  WHOSE choice the permanent is: off the ability's own source a counter is a
 *  resource paid (the `counters` Op's price for one non-P/T counter removed);
 *  off an announced target it leaves where the caster wants one gone — their
 *  own -1/-1, an opponent's +1/+1 — the `proliferate` reading. The SEARCH
 *  applies the pick through the real GRE and scores what left. */
const removeAnyCounter: Valuer<"removeAnyCounter"> = (op, ctx) => ({
    points: priced(
        ctx,
        "pump",
        "ref" in op.target && op.target.ref === "$source" ? -1 : 1
    ),
    tags: ["pump"],
});

/** CR 717.2a (issue #3234) — levelling a Class up. The Op itself writes one
 *  number; everything it is WORTH is the abilities the new level turns on
 *  (CR 717.2a's "as long as this Class is level N or greater, it has
 *  [abilities]"), and this valuer cannot see them: it is handed the Op, not the
 *  definition whose bars carry the section.
 *
 *  That is not the hole it looks like, because the two readers want different
 *  things. The SEARCH does not need this number — it applies the activation
 *  through the real GRE, so the granted statics are live at the leaf and the
 *  granted triggers fire in-tree; what the level bought is measured, not
 *  guessed. This valuer feeds the announcement-time card-script value, where
 *  the honest statement is "a permanent, one-way upgrade to my own permanent,
 *  bigger the higher the level" — a small positive `pump` that scales with the
 *  level reached. Deliberately NOT zero: a zero here ties the level-up against
 *  passing inside the outcome epsilon, and a tie falls to rollout noise (the
 *  `combat eval washed at horizon` shape), which is how a mechanic becomes one
 *  the bot only ever plays by accident. */
const setLevel: Valuer<"setLevel"> = (op, ctx) => ({
    points: priced(ctx, "pump", op.level),
    tags: ["pump"],
});

/** CR 701.37a (issue #3217) — "Monstrosity N" is, in board terms, N +1/+1
 *  counters on the permanent: priced exactly as the `counters` Op prices them,
 *  so a monstrosity and an equal "put N +1/+1 counters" never disagree. The
 *  designation itself has no rules meaning (CR 701.37b) — what it buys is the
 *  card's own "becomes monstrous" trigger, which the SEARCH measures by
 *  applying the activation through the real GRE (the trigger fires in-tree),
 *  just as `setLevel` leaves its section's abilities to the search. This
 *  static value cannot see that the permanent is already monstrous (it is
 *  handed the Op, never the board); the search can, and finds the no-op. */
const monstrosity: Valuer<"monstrosity"> = (op, ctx) => {
    const { amount: count, scaling } = ctx.value(op.count);
    return {
        points: priced(ctx, "pump", 2 * count),
        tags: tagScaling(scaling, "pump"),
    };
};

/** CR 701.34a (issue #10532) — PROLIFERATE: one more counter of each kind on
 *  every permanent and player the proliferator CHOOSES. The chooser picks
 *  only what helps them (their own +1/+1 or loyalty, an opponent's -1/-1 or
 *  poison), so the static read is "one more counter where I want one" —
 *  priced exactly as a single +1/+1 counter (`counters` prices one at 2
 *  stats). Which objects carry counters is board state this valuer is never
 *  handed; the SEARCH applies the pick through the real GRE and scores it.
 *  Never `board-scaling`: the Op takes no `EffectValue`. */
const proliferate: Valuer<"proliferate"> = (_op, ctx) => ({
    points: priced(ctx, "pump", 2),
    tags: ["pump"],
});

/** CR 122.5 / 122.8 (issue #11428) — every counter on one object moved onto
 *  another (or, from a departed object, put there). The kinds and the count
 *  are board state this valuer is never handed — a move is the source's
 *  counters, a put the counters a departed object left with — so the static
 *  read is the `proliferate` one: "counters land where I want them", priced
 *  as a single +1/+1 counter. The SEARCH applies the Op through the real GRE
 *  and scores what actually moved. Never `board-scaling`: no `EffectValue`. */
const moveCounters: Valuer<"moveCounters"> = (_op, ctx) => ({
    points: priced(ctx, "pump", 2),
    tags: ["pump"],
});

/** CR 702.171a/b — "becomes saddled" changes no characteristic: the
 *  designation has no rules meaning of its own (CR 702.171b). What it buys is
 *  the Mount's own "if this creature is saddled" payoff, which the SEARCH
 *  measures by applying the activation through the real GRE and playing the
 *  attack out — exactly how `setLevel` leaves its section's abilities to the
 *  search. Priced as a small pump so the static read is never neutral: the
 *  activation is a gift to its controller, and the tapped saddlers (the real
 *  cost) are priced by the cost side. */
const becomeSaddled: Valuer<"becomeSaddled"> = (_op, ctx) => ({
    points: priced(ctx, "pump", 1),
    tags: ["pump"],
});

/** CR 720.3a/b — "becomes solved" turns on the abilities of the Case's own
 *  "Solved" section, which the SEARCH plays through the real GRE: the
 *  `setLevel` reasoning, and the `becomeSaddled` price, so the static read is
 *  never neutral. */
const becomeSolved: Valuer<"becomeSolved"> = (_op, ctx) => ({
    points: priced(ctx, "pump", 1),
    tags: ["pump"],
});

// -------------------------------------------------------------------------
// Backfill-Op valuers (issue #1430). Each maps its Op onto the SAME fixed
// feature basis the charter Ops use — no per-card shapes, no new dimensions.
// Where an Op's worth is genuinely context-only or negligible (a pure enabler
// like `setColor`/`nameCard`), the valuer returns `ZERO_OP_VALUE` rather than
// inventing a magnitude.
// -------------------------------------------------------------------------

const addMana: Valuer<"addMana"> = (op, ctx) => {
    // A computed per-colour amount (a `count`, a `ref`) is read through
    // `ctx.value` like every other numeric position, never summed as zero.
    let total = 0;
    const tags: ValueTag[] = ["ramp"];
    const entryList = Object.values(op.mana);
    for (let i = 0; i < entryList.length; i++) {
        const entry = entryList[i];
        const { amount, scaling } = ctx.value(entry);
        total += Math.max(0, amount);
        const tagList = tagScaling(scaling, "ramp");
        for (let j = 0; j < tagList.length; j++) {
            const tag = tagList[j];
            if (!tags.includes(tag)) tags.push(tag);
        }
    }
    return { points: priced(ctx, "ramp", total), tags };
};

// CR 106.1b — one mana of a type the firing tap produced: one mana of ramp,
// whichever type the recipient picks.
const addManaOfProducedType: Valuer<"addManaOfProducedType"> = (_op, ctx) => ({
    points: priced(ctx, "ramp", 1),
    tags: ["ramp"],
});

// CR 106.4 (issue #5260) — a player's unspent mana is lost. The feature basis
// has no dimension for floating mana, so the drain prices at zero, like a pure
// enabler such as `setColor`. The sign (harmful to the recipient) is
// `OP_BENEFICENCE`'s, so a drain aimed at oneself still reads as a self-harm.
const drainManaPool: Valuer<"drainManaPool"> = () => ZERO_OP_VALUE;

const addSubtype: Valuer<"addSubtype"> = () => ZERO_OP_VALUE;

const animate: Valuer<"animate"> = (op, ctx) => {
    const points =
        ANIMATE_DISCOUNT *
        creatureValueRaw(
            // Both absent (issue #7212): the body is the permanent's own, which
            // a leaf valuer has no state to read; the animation prices as the
            // bare type change. A value read off the game (issue #10555 —
            // "each equal to its mana value") grounds like every other amount;
            // a literal grounds to itself, so literal animations price as
            // before.
            Math.max(
                0,
                op.power === undefined ? 0 : ctx.value(op.power).amount
            ),
            Math.max(
                0,
                op.toughness === undefined ? 0 : ctx.value(op.toughness).amount
            ),
            op.grantedAbilities ?? []
        );
    const tags: ValueTag[] = op.duration ? ["pump", "tempo"] : ["pump"];
    return { points, tags };
};

// A base-P/T set (CR 613.4b layer 7b). The in-scope callers overwhelmingly
// SHRINK an opponent's creature (Sorceress Queen 0/2, Island of Wak-Wak /
// Singing Tree power 0) — a targeted soft-removal / neutralize, valued like a
// combat restriction. (A rare buff-direction set, the 5/5, is the exception the
// flat heuristic tolerates.)
const setBasePT: Valuer<"setBasePT"> = (op) => ({
    points: SET_BASE_PT_VALUE,
    tags: isAnnouncedTarget(op.target)
        ? ["boardRemoval", "targeted"]
        : ["boardRemoval"],
});

const armGraveyardRedirect: Valuer<"armGraveyardRedirect"> = () =>
    ZERO_OP_VALUE;

const attach: Valuer<"attach"> = (op) => ({
    points: ATTACH_VALUE,
    tags: isAnnouncedTarget(op.target) ? ["pump", "targeted"] : ["pump"],
});

const becomeMonarch: Valuer<"becomeMonarch"> = () => ({
    points: MONARCH_VALUE,
    tags: ["cardAdvantage"],
});

// CR 701.54 — the Ring tempts you: the emblem's evasion and legendary on a
// creature now, and one more level of its cumulative abilities. Priced like a
// small permanent pump plus card selection, never board-scaling: the Op takes
// no `EffectValue`.
const ringTempts: Valuer<"ringTempts"> = () => ({
    points: RING_TEMPTS_VALUE,
    tags: ["pump", "cardAdvantage"],
});

const choiceOp: Valuer<"choice"> = () => {
    // A mid-resolution pick carries no intrinsic material of its own — its
    // consequence is read back by a LATER Op (`sacrifice`, `discard`,
    // `moveZone`) through the picks binding, valued by that Op instead.
    return ZERO_OP_VALUE;
};

// `delayedTrigger`/`divideIntoPiles` recurse into a nested Effect Script, so
// their valuers are declared where `valueEffectScript` is hoisted (function
// declarations hoist module-wide, so the forward reference below is safe).
//
// Issue #1964 — `withCapturedSourceAliases` extends `ctx` with any `capture`
// binding that aliases the ability's own battlefield source BEFORE recursing,
// so a nested self-bounce (Dash's `moveZone { ref: "$self" } -> hand`, where
// `$self` was captured as `{ ref: "$source" }`) is priced as the self-cost it
// is rather than the generic bounce benefit — the recursion is exactly where
// that context has to survive or the fix reaches nothing inside the body.
//
// Issue #3292 — the nested body does NOT inherit the outer walk's
// `ScriptScope`; it starts from the one `withCapturedScopeAliases` derives
// from the `capture` map alone. That is the binding rule the Op itself
// declares: `capture` keys "become the body's ONLY initial bindings — outer
// bindings, `$source` included, are NOT visible inside the body"
// (`cards/types.ts`). Passing the outer set through wholesale would let an
// outer `choice { bind: "$sac" }` sign an unrelated same-named binding inside
// the body; passing nothing at all would drop the attribution for a body that
// captures the picks ref under a new name. The body's OWN `choice` Ops
// accumulate on top, as at any other level.
//
// A `control-lost` watch ("Sacrifice it when you lose control of this
// creature", CR 603.7a) fires only on a steal or the source leaving — an event
// no static reading can foresee — so its body is not charged to the return it
// is linked to.
const delayedTrigger: Valuer<"delayedTrigger"> = (op, ctx, scope) =>
    op.timing === "control-lost" ||
    restoresWatchedObject(op) ||
    blinksWatchedAttacker(op)
        ? ZERO_OP_VALUE
        : valueEffectScript(
              op.effects,
              withCapturedSourceAliases(
                  withOwnAnnouncement(ctx, op),
                  op.capture
              ),
              withCapturedScopeAliases(scope, op.capture)
          );

/** The delayed-trigger timings that fire when the watched object leaves the
 *  battlefield (CR 603.10a), on an event no static reading can foresee. */
const LEAVE_WATCH_TIMINGS: ReadonlySet<string> = new Set([
    "leaves-battlefield",
    "leaves-battlefield-indefinite",
    "dies",
]);

/** Whether `op` waits for its watched object to leave the battlefield and
 *  does nothing but return that same object there ("when it dies or is
 *  exiled, return it to the battlefield tapped", earthbend's return). It
 *  triggers only the next time its event occurs (CR 603.7b), so only if the
 *  object leaves, and its effect puts back the board the evaluation already
 *  scores as standing. Priced as a gain, each branch read one `recursion`
 *  unit as if both were certain, which made an animated land's insurance
 *  worth more than the creature that animated it. */
function restoresWatchedObject(
    op: Extract<EffectOp, { op: "delayedTrigger" }>
): boolean {
    if (!LEAVE_WATCH_TIMINGS.has(op.timing) || op.watch === undefined) {
        return false;
    }
    const watched = JSON.stringify(op.watch);
    const restored = new Set(
        Object.entries(op.capture ?? {})
            .filter(([, anchor]) => JSON.stringify(anchor) === watched)
            .map(([name]) => name)
    );
    return (
        op.effects.length > 0 &&
        op.effects.every(
            (e) =>
                e.op === "moveZone" &&
                "to" in e &&
                e.to === "battlefield" &&
                "target" in e &&
                typeof e.target === "object" &&
                e.target !== null &&
                "ref" in e.target &&
                restored.has(e.target.ref as string)
        )
    );
}

/** Whether `op` waits for the creature it watches to deal combat damage and
 *  does nothing but offer to exile that same creature and return it at once
 *  ("you may exile it. If you do, return it to the battlefield", CR 603.7b).
 *  The same two reasons as `restoresWatchedObject`: the damage may never be
 *  dealt, and the effect puts back the board the evaluation already scores as
 *  standing. Read as a removal and a reanimation, it made the card worth more
 *  waiting in the hand than its body on the battlefield. */
function blinksWatchedAttacker(
    op: Extract<EffectOp, { op: "delayedTrigger" }>
): boolean {
    if (op.timing !== "this-turn-watched-creature-deals-combat-damage")
        return false;
    const [offer, gate, ...rest] = op.effects;
    const accepted =
        offer?.op === "mayPay" &&
        offer.cost === undefined &&
        gate?.op === "if" &&
        gate.else === undefined &&
        rest.length === 0
            ? gate.then
            : op.effects;
    const [exiled, returned] = accepted;
    return (
        accepted.length === 2 &&
        exiled?.op === "exile" &&
        exiled.bind !== undefined &&
        "ref" in exiled.target &&
        exiled.target.ref === "$event.damageSource" &&
        returned?.op === "moveZone" &&
        "target" in returned &&
        returned.to === "battlefield" &&
        "ref" in returned.target &&
        returned.target.ref === exiled.bind
    );
}

// CR 603.12 — a reflexive trigger's whole value IS its body: the Op itself
// only queues a stack object. Same recursion as `delayedTrigger`, and with no
// discount for the wait — as that Op has none either (issue #3383 corrected
// this comment, which claimed a discount its sibling above has never applied).
// The delayed-trigger TEMPLATE reader (`cardScriptValue.ts`) applies none
// either, so a CAPTURE-FREE body prices the same however it was scheduled; a
// body that READS a binding is valued here (the `capture` aliases make its
// sign right) and skipped there (the template path cannot place the captured
// subject, so it fails closed at zero). Same
// `capture`-alias threading as `delayedTrigger` (issue #1964) — a reflexive
// self-bounce would hit the identical mis-scoring otherwise.
const reflexiveTrigger: Valuer<"reflexiveTrigger"> = (op, ctx, scope) =>
    valueEffectScript(
        op.effects,
        withCapturedSourceAliases(withOwnAnnouncement(ctx, op), op.capture),
        withCapturedScopeAliases(scope, op.capture)
    );

const digMatchingToHand: Valuer<"digMatchingToHand"> = () => ({
    points: CARD_SELECTION_VALUE,
    tags: ["cardAdvantage", "board-scaling"],
});

// CR 701.20a / 401.4 (issue #1364, Atraxa) — a categorized reveal-and-keep.
// Its ceiling is one card per category, but the REAL yield is capped by how
// many distinct categories the revealed window happens to represent, which is
// unknowable at scoring time (the library is hidden). Value it at the number
// of categories, damped: a nine-category Atraxa reliably nets ~3-4 cards off a
// ten-card window, not nine. Never scaling — `look`/`categories` are literals.
const CATEGORIZED_KEEP_YIELD = 0.4; // categories → expected cards actually kept
const revealAndCategorize: Valuer<"revealAndCategorize"> = (op) => ({
    points: Math.round(
        op.categories.length * CATEGORIZED_KEEP_YIELD * CARD_SELECTION_VALUE
    ),
    tags: ["cardAdvantage"],
});

// CR 601.2b / 701.9 — per-category choice from a set, applied once per player
// via `forEach { set: "players" }` (Noxious Vapors / Planar Overlay both read
// "each player…"). Whichever player `op.player` resolves to acts on THEIR OWN
// hand/battlefield, so the sign mirrors `discard`'s harmful-by-default
// convention: negative when `op.player` is LITERALLY the caster (a genuine
// self-cost — the caster's own hand gets thinned, or their own land gets
// bounced), positive otherwise.
//
// The two player-ref traps `dealDamage` guards against apply here verbatim:
//   - `{ ref: "$each" }` — the `forEach { set: "players" }` iteration variable.
//     The walker evaluates a context-free `forEach` body ONCE, so no second,
//     opposite-signed iteration cancels it: a self-negative reading would be a
//     self-negative score and the bot would never cast its own symmetric
//     sweeper. Scored NEUTRAL, like every other symmetric each-player effect.
//   - a BOUND `{ ref }` — context-free `isSelf` maps every `{ ref }` object to
//     self, so a bound player ref must be treated as NOT self and take the
//     harmful-by-default (opponent-directed) sign.
const CATEGORIZED_SWEEP_VALUE = 15; // Noxious Vapors — hand thinned to ≤1-per-colour, own worse cards lost
const CATEGORIZED_BOUNCE_VALUE = 10; // Planar Overlay — a land returns to hand, a turn of tempo
const chooseCategorized: Valuer<"chooseCategorized"> = (op, ctx) => {
    const bounce = op.onPicked === "returnToHand";
    const tags: ValueTag[] = bounce ? ["tempo"] : ["cardAdvantage"];
    // Symmetric each-player sweep — hits the caster too, net neutral.
    if (isEachPlayerRef(op.player)) return { points: 0, tags };
    const self =
        typeof op.player === "object" && "ref" in op.player
            ? false
            : ctx.isSelf(op.player, "opponent");
    if (self) tags.push("self-cost");
    const magnitude = bounce
        ? CATEGORIZED_BOUNCE_VALUE
        : CATEGORIZED_SWEEP_VALUE;
    return { points: magnitude * (self ? -1 : 1), tags };
};

// CR 702.75a (issue #783) — HIDEAWAY: one card of the looked-at window is set
// aside face down for a LATER conditional free play. Worth less than an
// impulse-drawn card in hand (the payoff is gated on a condition that may never
// be met and the card is unusable until then) but strictly more than nothing:
// half a card's selection value, never scaling (`look` is the keyword's literal
// N and does not change how many cards are exiled — always exactly one).
const HIDEAWAY_YIELD = 0.5;
const hideaway: Valuer<"hideaway"> = () => ({
    points: Math.round(HIDEAWAY_YIELD * CARD_SELECTION_VALUE),
    tags: ["cardAdvantage"],
});

// CR 701.62a (issue #2072) — MANIFEST DREAD: a face-down 2/2 creature body
// (CR 701.40a) plus one card of selection out of a two-card window (the kept
// card is the better of two; the other is binned, CR 701.62a). The body is
// priced exactly like a 2/2 vanilla creature token — its turn-up upside is a
// later special action the search values on its own when it is affordable —
// and the selection like one scry card. Never `board-scaling`: the Op takes no
// `EffectValue`, so nothing about it scales with the board.
const manifestDread: Valuer<"manifestDread"> = (_op, ctx) => ({
    points:
        ctx.latent.weights.tokens * creatureValueRaw(2, 2, []) +
        SCRY_PER_CARD_VALUE,
    tags: ["tokens", "cardAdvantage"],
});

// CR 701.58a (issue #11962) — CLOAK: a face-down 2/2 creature body with
// ward {2}, out of the cloaking player's own library. Priced like a 2/2
// vanilla creature token, as `manifestDread`'s body is: the ward is priced by
// its expanded trigger script on the live permanent (never in the keyword
// table, so it is not counted twice), and the turn-up upside is a later
// special action the search values on its own when it is affordable. No card
// selection — the top card is taken blind. Never `board-scaling`: the Op takes
// no `EffectValue`.
const cloak: Valuer<"cloak"> = (_op, ctx) => ({
    points: ctx.latent.weights.tokens * creatureValueRaw(2, 2, []),
    tags: ["tokens"],
});

// `keepTo` (issue #2070) is not read here — the heuristic values "cards
// selected out of a look window" the same whether they land in hand, on top
// of the library, or onto the battlefield (issue #3249 — all beat a random
// topdeck, and the sign is what the search needs); a card-shaped refinement
// (e.g. weighing library-top lower once a second `keepTo` consumer exists)
// is a future bot-change concern, not this issue's scope.
const lookDistribute: Valuer<"lookDistribute"> = (op, ctx) => {
    const { amount, scaling } = op.take
        ? ctx.value(op.take)
        : { amount: 1, scaling: false };
    return {
        points: amount * CARD_SELECTION_VALUE,
        tags: tagScaling(scaling, "cardAdvantage"),
    };
};

const discard: Valuer<"discard"> = (op, ctx) => {
    // Harmful-by-default assumption (mirrors `loseLife`): a discard targets
    // the OPPONENT unless the player ref clearly resolves to the caster.
    const self = ctx.isSelf(op.player, "opponent");
    const sign = self ? -1 : 1;
    if (op.cards) {
        const tags: ValueTag[] = ["cardAdvantage"];
        if (self) tags.push("self-cost");
        return { points: DISCARD_VALUE * sign, tags };
    }
    if (op.filter) {
        // Issue #2713 — the filter shape ("discards all cards with that name",
        // Cabal Therapy). It is NOT a whole-hand discard: a predicate over a
        // hand typically matches one or two cards, and pricing it at the
        // whole-hand magnitude would make a one-card strip read as a Wheel of
        // Fortune. One card's disruption weight, marked scaling because the
        // real count is a live hand read this static model cannot make.
        const tags = tagScaling(true, "cardAdvantage");
        if (self) tags.push("self-cost");
        return { points: DISCARD_VALUE * sign, tags };
    }
    // Issue #5162 — one side of a Differential Reading reads the hand that
    // leaves off the board (`EachPlayerSide.handWorth`).
    const side = eachPlayerSideOf(op.player, ctx);
    if (side) return eachPlayerHandLeaves(side);
    // Whole-hand discard — no live hand-size reader on `GroundingContext`, so
    // a representative multi-card magnitude stands in for both modes.
    const tags = tagScaling(true, "cardAdvantage");
    if (self) tags.push("self-cost");
    return { points: WHOLE_HAND_DISCARD_VALUE * sign, tags };
};

const discardAtRandom: Valuer<"discardAtRandom"> = (op, ctx) => {
    // Harmful-by-default (mirrors `discard`/`loseLife`): a random discard is
    // aimed at the OPPONENT unless the player ref resolves to the caster. The
    // `count` scales the magnitude (Mind Twist's {X}); one discarded card is
    // worth DISCARD_VALUE, the same disruption weight as a `discard` picks-op.
    const { amount, scaling } = ctx.value(op.count);
    const self = ctx.isSelf(op.player, "opponent");
    const sign = self ? -1 : 1;
    const tags = tagScaling(scaling, "cardAdvantage");
    if (self) tags.push("self-cost");
    return { points: amount * DISCARD_VALUE * sign, tags };
};

// CR 400.7 (issue #1947) — a random pick from a source-linked exile pile,
// returned to its OWNER's hand (Skyship Weatherlight). Modeled as a flat
// regrowth-style card-advantage gain (one `latent.tempo` unit — "bounce (tempo
// removal) / regrowth (card advantage)" framing) — the static model cannot
// know which card the seeded RNG will pick, so it values the ACT of
// retrieval rather than any specific card, the same flat-constant treatment
// `grantCastFromExile` uses for an equally unknowable card-specific outcome.
const randomExileToHand: Valuer<"randomExileToHand"> = (_op, ctx) => ({
    points: priced(ctx, "tempo"),
    tags: ["cardAdvantage"],
});

const divideIntoPiles: Valuer<"divideIntoPiles"> = (op, ctx, scope) => {
    // Issue #1521 — NOT a coin flip: the `chooser` (not the `divider`) picks
    // which pile runs `chosenEffect` vs. `otherEffect` (ADR 0053), so this is
    // a MINIMAX pick, not an even-odds draw. When the CASTER is the chooser
    // (Fact or Fiction: divider="opponent", chooser="controller") they pick
    // whichever pile serves them best — the BEST case (max). When the
    // OPPONENT is the chooser (Death or Glory / Stand or Fall / Bend or
    // Break's forced half: divider="controller", chooser="opponent" — the
    // adversarial case this issue targets), they hand the caster the split
    // that serves the caster least — the WORST case (min), always ≤ the
    // naive average the old code used.
    // Both pile scripts are inline continuations of THIS resolution, so they
    // inherit the walk-local binding scope (issue #3292) — unlike a
    // delayed/reflexive body, nothing here crosses a `capture` boundary.
    const chosen = valueEffectScript(op.chosenEffect, ctx, scope);
    const other = valueEffectScript(op.otherEffect, ctx, scope);
    const tags = new Set<ValueTag>(
        chosen.tags.concat(other.tags, ["disruption"])
    );
    const chooserIsSelf = ctx.isSelf(op.chooser, "opponent");
    const points = chooserIsSelf
        ? Math.max(chosen.points, other.points)
        : Math.min(chosen.points, other.points);
    return { points, tags: [...tags] };
};

const emblem: Valuer<"emblem"> = () => ({
    points: EMBLEM_VALUE,
    tags: ["pump"],
});

const extraTurn: Valuer<"extraTurn"> = () => ({
    points: EXTRA_TURN_VALUE,
    tags: ["tempo"],
});

// CR 500.8 (issue #2886) — an additional combat phase: another attack step with
// the same board, so tempo, priced at the combat share of an extra turn.
//
// NOT the extra-turn STRUCTURAL CREDIT, and must never become it (ADR 0111
// decision 6). That credit lives in `selectRootMove` (`search.ts`) and exists
// only because an extra TURN falls OUTSIDE the rollout horizon — ADR 0015 ends
// each rollout at the bot's next precombat main phase, so the granted turn is
// never played out and its value would otherwise be invisible. An extra COMBAT
// is INSIDE the horizon (`rollout` breaks only at the root-clock boundary,
// `pastRootHorizon`), so it is simulated and its value
// reaches the edge's mean reward by ordinary measurement; adding a reward
// credit for it would double-count. This table is the orthogonal thing: a
// caster-relative PRIOR over candidate cards/choices (`candidateValue.ts`,
// `choicePriors.ts`), never a term added to a rollout's reward.
const extraCombat: Valuer<"extraCombat"> = () => ({
    points: EXTRA_COMBAT_VALUE,
    tags: ["tempo"],
});

// CR 614.10 (issue #1957) — the mirror of `extraTurn`: forfeiting a whole
// turn is worth -SKIP_TURN_VALUE to whoever skips it, +SKIP_TURN_VALUE to the
// CASTER when it is the opponent who skips. Harmful-by-default (mirrors
// `loseLife`): an ambiguous player ref (an announced target slot) is assumed
// to name the OPPONENT unless it resolves to the caster — `ctx.isSelf(op.player,
// "opponent")`, not `"self"` (the latter is the BENEFICIAL-op assumption and
// would price a future "target player skips their next turn" card as though
// the bot always inflicted the skip on itself). The shipped card (Waterspout
// Elemental) passes the literal `"controller"`, which `isSelf` resolves to
// `true` regardless of the assumption, so its valuation is unchanged by this.
const skipNextTurn: Valuer<"skipNextTurn"> = (op, ctx) => {
    const self = ctx.isSelf(op.player, "opponent");
    const tags: ValueTag[] = ["tempo"];
    if (self) tags.push("self-cost");
    return { points: (self ? -1 : 1) * SKIP_TURN_VALUE, tags };
};

// CR 724.1 (issue #8446) — controlling a player's next turn takes that turn's
// decisions away from them: at least the turn they would have played
// (`CONTROL_TURN_VALUE`), credited to the caster when the controlled player is
// the opponent. Harmful-by-default like `skipNextTurn`: an announced target
// slot is assumed to name the OPPONENT. Controlling yourself (CR 724.9) changes
// who decides nothing, so it is worth nothing rather than a cost.
const controlNextTurn: Valuer<"controlNextTurn"> = (op, ctx) => ({
    points: ctx.isSelf(op.player, "opponent") ? 0 : CONTROL_TURN_VALUE,
    tags: ["tempo"],
});

const gainControl: Valuer<"gainControl"> = (op, ctx) => ({
    points: pricedFraction(
        ctx,
        "boardRemoval",
        op.duration === "until-end-of-turn"
            ? REMOVAL_COMPLETENESS.gainControlThisTurn
            : REMOVAL_COMPLETENESS.gainControl,
        victimUnitsFor(op.target, ctx)
    ),
    tags: isAnnouncedTarget(op.target)
        ? ["boardRemoval", "targeted"]
        : ["boardRemoval"],
});

// CR 122.1 — counters put on a PLAYER. The sign depends on the KIND, not just
// on who receives them (issue #1969): energy and experience are resources the
// recipient wants, poison is an attack on them (CR 122.1f — ten loses the
// game). Written as an exhaustive `Record` over `PlayerCounterKind` so a new
// kind is a type error here rather than a silently-neutral valuation.
const PLAYER_COUNTER_WEIGHT: Readonly<
    Record<PlayerCounterKind, { points: number; gift: boolean; tag: ValueTag }>
> = {
    energy: {
        points: ENERGY_PER_POINT,
        gift: PLAYER_COUNTER_IS_RESOURCE.energy,
        tag: "ramp",
    },
    experience: {
        points: EXPERIENCE_PER_POINT,
        gift: PLAYER_COUNTER_IS_RESOURCE.experience,
        tag: "ramp",
    },
    poison: {
        points: POISON_PER_COUNTER,
        gift: PLAYER_COUNTER_IS_RESOURCE.poison,
        tag: "lifeSwing",
    },
};

const addPlayerCounter: Valuer<"addPlayerCounter"> = (op, ctx) => {
    const { amount, scaling } = ctx.value(op.amount);
    const weight = PLAYER_COUNTER_WEIGHT[op.counter];
    // A gift defaults to the caster ("you get {E}"); an attack defaults to the
    // opponent ("target player gets a poison counter"), mirroring
    // `gainLife`/`loseLife`.
    const self = ctx.isSelf(op.player, weight.gift ? "self" : "opponent");
    const good = weight.gift ? self : !self;
    const tags = tagScaling(scaling, weight.tag);
    if (weight.gift && !self) tags.push("self-cost");
    return {
        points: amount * weight.points * (good ? 1 : -1),
        tags,
    };
};

/** The features a granted keyword loads onto. A PROTECTIVE keyword
 *  (`isDefensiveKeyword`: indestructible, shroud, hexproof, protection) is a
 *  `protection` unit — it answers the opponent's removal — never the evasion
 *  a one-turn haste or flying grant is. Protection from a quality is both:
 *  CR 702.16b/e — no targeting by, no damage from, the quality — and
 *  CR 702.16f — no blocking by creatures with it. */
function grantedKeywordFeatures(ability: string | undefined): Feature[] {
    if (ability === undefined || !isDefensiveKeyword(ability)) {
        return ["evasion"];
    }
    return isProtectionAbility(ability)
        ? ["protection", "evasion"]
        : ["protection"];
}

const grantAbility: Valuer<"grantAbility"> = (op, ctx) => {
    // CR 508.1d (issue #1972) — "attacks each combat if able" is a constraint,
    // not evasion: it adds no feature a creature scores on, and its cost (a
    // forced attack into a bad board) is a combat outcome the search reaches
    // by playing the declaration out. Its sign is `opBeneficence`'s.
    if (op.attackRequirement) {
        return {
            points: 0,
            tags: isAnnouncedTarget(op.target) ? ["targeted"] : [],
        };
    }
    const features = grantedKeywordFeatures(op.ability);
    const tags: ValueTag[] = [...features];
    if (isAnnouncedTarget(op.target)) tags.push("targeted");
    return {
        points: features.reduce((sum, f) => sum + priced(ctx, f), 0),
        tags,
    };
};

// CR 613.1f (issue #2125) — losing ONE keyword. The usual case is taking an
// opponent's evasion away (Radjan Spirit's "loses flying until end of turn"),
// the mirror image of `grantAbility`'s keyword leg, so it is priced on the
// same evasion feature. Losing a DRAWBACK keyword (Elder Land Wurm shedding
// defender) is worth the same magnitude to its controller; which way it cuts
// is `opBeneficence`'s call, not the magnitude's.
const loseAbility: Valuer<"loseAbility"> = (op, ctx) => ({
    points: priced(ctx, "evasion"),
    tags: isAnnouncedTarget(op.target) ? ["evasion", "targeted"] : ["evasion"],
});

// Backfilled Op (issue #1515). Unlike `grantCastFromExile`/
// `grantCastFromGraveyard` (which only grant a LATER impulse window), this Op
// resolves the mini-cast NOW — the realized value is the recursive value of
// whatever gets cast, unknowable to the flat static model, so it always
// carries `board-scaling`. `free` (Cascade-style, no mana spent) is valued
// above a plain drawn card; a paid mini-cast nets far less since the mana
// cost offsets most of the cast card's own worth.
const castDuringResolution: Valuer<"castDuringResolution"> = (op) => ({
    points: op.free
        ? CAST_DURING_RESOLUTION_FREE_VALUE
        : CAST_DURING_RESOLUTION_PAID_VALUE,
    tags: tagScaling(true, "cardAdvantage"),
});

// CR 702.85a (issue #3216) — cascade's whole triggered ability. Valued like the
// free `castDuringResolution` it literally runs for its middle clause, one notch
// lower: the cast is free, but the caster picks nothing (the walk names the
// card), the walk can end with no qualifying card at all, and the cards it
// exiled are buried on the bottom rather than kept. `board-scaling` for the
// same reason `castDuringResolution` is — which spell comes off the top is
// unknowable to a flat static model.
const cascade: Valuer<"cascade"> = () => ({
    points: CASCADE_VALUE,
    tags: tagScaling(true, "cardAdvantage"),
});

// A cast permission on one known card — from exile (an impulse window) or a
// graveyard, for its own cost or with flashback (CR 702.34a, issue #4756) — is
// one card of card advantage, priced at the fitted `latent.cardAdvantage` unit
// a drawn card carries (issue #4217, PRD #4754: an ETB Ability's potential is
// a Latent Weight, never a bespoke constant). A drawn card is paid for too, so
// the cost the permission leaves owed is no discount against it. At the old
// flat 20 a creature whose ETB grants one read as worth less held than its
// bare body cast into nothing.
const grantCastPermission = (
    _op: unknown,
    ctx: GroundingContext
): ReturnType<Valuer<"grantFlashback">> => ({
    points: priced(ctx, "cardAdvantage"),
    tags: ["cardAdvantage"],
});

const grantCastFromExile: Valuer<"grantCastFromExile"> = grantCastPermission;

const grantCastFromGraveyard: Valuer<"grantCastFromGraveyard"> =
    grantCastPermission;

// CR 723.3a/c (issue #3689) — becoming prepared creates an exiled copy of the
// prepare spell its controller may cast: a cast permission on one known card,
// priced like the grants above. A refused subject (no prepare spell, already
// prepared) is a no-op the grounding context cannot see, read at its yield.
const becomePrepared: Valuer<"becomePrepared"> = grantCastPermission;

const grantFlashback: Valuer<"grantFlashback"> = grantCastPermission;

const grantGraveyardPlay: Valuer<"grantGraveyardPlay"> = () => ({
    points: GRANT_GRAVEYARD_PLAY_VALUE,
    tags: tagScaling(true, "cardAdvantage"),
});

// Both shapes move no card: a shuffle reorders, a look (issue #11071) only
// grants its owner knowledge, whose value lands on the Ops that consume the
// window (the later pick and move), not here.
const libraryLook: Valuer<"libraryLook"> = () => ZERO_OP_VALUE;

/** CR 701.13 (issue #3235) — exiling the top of a library is the same
 *  library-resource shift milling is, and unrecoverable rather than merely
 *  displaced, so it carries `mill`'s per-card magnitude. What it does NOT
 *  carry is mill's default SEAT: every Oracle text that reaches this Op exiles
 *  the caster's OWN library (the impulse shape), so an unresolvable ref reads
 *  as SELF and the points come out negative. The upside of an impulse
 *  is priced by the paired `grantCastFromExile`, which has its own valuer —
 *  double-counting it here would make a bare "exile the top card" look like
 *  card advantage it does not produce on its own. */
const exileTopOfLibrary: Valuer<"exileTopOfLibrary"> = (op, ctx) => {
    const { amount, scaling } = ctx.value(op.count ?? 1);
    const self = ctx.isSelf(op.player, "self");
    return {
        points: amount * MILL_PER_CARD_VALUE * (self ? -1 : 1),
        tags: tagScaling(scaling, "cardAdvantage"),
    };
};

// issue #7204 — expected passes of a `repeatWhile: "sharedColor"` mill
// (Grindstone). The library is hidden, so the valuer prices the geometric
// mean of an even repeat chance: 1 / (1 − ½) = 2 passes. A two-colour deck
// sits near it; a mono-colour deck runs far longer, which this undercounts —
// the safe direction for a card whose ceiling is "mill the whole library".
const MILL_REPEAT_EXPECTED_PASSES = 2;

const mill: Valuer<"mill"> = (op, ctx) => {
    const { amount, scaling } = ctx.value(op.count);
    const passes = op.repeatWhile ? MILL_REPEAT_EXPECTED_PASSES : 1;
    // Harmful-by-default assumption: milling targets the OPPONENT (a
    // library-resource denial) unless the ref clearly resolves to the caster.
    const self = ctx.isSelf(op.player, "opponent");
    return {
        points: amount * passes * MILL_PER_CARD_VALUE * (self ? -1 : 1),
        tags: tagScaling(scaling, "cardAdvantage"),
    };
};

// Reveal the top N and route each by what it is (Nadu, Winged Wisdom). Every
// destination in `RevealRouteDestination` still gets the card OUT of the
// library, so the yield is one card of advantage per revealed card regardless
// of which route fires — a land hitting the battlefield and a spell hitting
// the hand are both worth roughly a drawn card here. Routes sending cards to
// the graveyard/exile are self-mill and worth strictly less, so the per-card
// value is damped off one `cardAdvantage` unit rather than taken at face value.
const REVEAL_ROUTE_PER_CARD = 35;
const revealTopAndRoute: Valuer<"revealTopAndRoute"> = (op, ctx) => {
    const { amount, scaling } = op.count
        ? ctx.value(op.count)
        : { amount: 1, scaling: false };
    return {
        points: amount * REVEAL_ROUTE_PER_CARD,
        tags: tagScaling(scaling, "cardAdvantage"),
    };
};

// CR 701.20a (issue #2707) — reveal from the top UNTIL a match, that card to
// `match`, everything else to `rest` (Oath of Druids). Priced off the MATCH
// leg alone, as ONE scalar: the size of the revealed prefix is decided by a
// hidden library the valuer cannot see, so any per-card term would be a guess
// multiplied by a guess. The match leg is the whole reason a card prints this,
// and its worth is set by WHERE the match lands:
//   battlefield → a free permanent straight out of the library, the
//                 library-sourced twin of graveyard reanimation → one `recursion` unit
//   hand        → one card of advantage, dug for rather than drawn → one `cardAdvantage` unit
//   graveyard   → a filtered self-mill, a graveyard-deck enabler   → a tuck
//   exile       → the card leaves the game; the reveal is the point → SCRY_PER_CARD_VALUE
// The prefix sent to `rest` is deliberately NOT netted out. It is a real cost
// when it self-mills (Oath) and a real gain when it fills a graveyard deck,
// and the valuer cannot tell which without knowing the deck — a signed guess
// would be worse than none, and the sign it would flip is the one
// `OP_BENEFICENCE` below reads.
function revealUntilMatchValue(
    match: RevealRouteDestination,
    ctx: GroundingContext
): number {
    switch (match) {
        case "battlefield":
            return priced(ctx, "recursion");
        case "hand":
            return priced(ctx, "cardAdvantage");
        case "graveyard":
            return pricedFraction(ctx, "tempo", RETURN_COMPLETENESS.tuck);
        case "exile":
            return SCRY_PER_CARD_VALUE;
    }
}
const revealUntilMatch: Valuer<"revealUntilMatch"> = (op, ctx) => ({
    points: revealUntilMatchValue(op.match, ctx),
    // Never `board-scaling`: the Op takes no `EffectValue`, so there is no
    // amount that could scale with the board.
    tags: ["cardAdvantage"],
});

// CR 701.44 (issue #2376) — Explore. A TWO-BRANCH effect whose branch is
// decided by a card the valuer cannot see (the top of a hidden library), so it
// gets ONE scalar rather than a guess at which branch fires. That is honest
// here precisely because the two branches are worth almost the same in this
// basis:
//   land    → the card goes to hand                       CARD_SELECTION_VALUE 30
//   nonland → a +1/+1 counter, i.e. 2 stats             2 * `latent.pump`      18
//             + a keep-or-bin Surveil 1 (CR 701.25)       SCRY_PER_CARD_VALUE  10  = 28
// Tagged on BOTH features it can produce — the counter is `pump`, the card
// selection is `cardAdvantage` — since neither is conditional on anything the
// valuer knows. Never `board-scaling`: the Op takes no `EffectValue`, so there
// is no amount that could scale with the board.
const EXPLORE_VALUE = 29;
const explore: Valuer<"explore"> = (op) => ({
    points: EXPLORE_VALUE,
    tags: isAnnouncedTarget(op.target)
        ? ["pump", "cardAdvantage", "targeted"]
        : ["pump", "cardAdvantage"],
});

const nameCard: Valuer<"nameCard"> = () => ZERO_OP_VALUE;
// CR 205.3m (issue #3721) — a BIND-ONLY Op: choosing a creature type moves no
// material by itself. Every point it is worth is carried by the Ops that read
// its binding back (Tsabo's Decree's `discard` and `destroy`), which the
// script walk prices on their own. Same ZERO as `nameCard` directly above, and
// for the identical reason.
const chooseCreatureType: Valuer<"chooseCreatureType"> = () => ZERO_OP_VALUE;
// CR 205.3i — the land-type sibling, BIND-ONLY for the identical reason: the
// value is in the `setSubtype` that reads the chosen types back.
const chooseLandType: Valuer<"chooseLandType"> = () => ZERO_OP_VALUE;
// CR 701.38 (issue #2071) — BIND-ONLY: a vote moves no material by itself;
// its winners are what the following Op acts on (Council's Judgment's
// `forEach` + `exile`), which the script walk prices on its own.
const vote: Valuer<"vote"> = () => ZERO_OP_VALUE;

const preventDamage: Valuer<"preventDamage"> = (op, ctx, scope) => {
    if (op.mode === "next-n") {
        const { amount, scaling } = ctx.value(op.amount);
        return {
            points: priced(ctx, "lifeSwing", amount),
            tags: tagScaling(scaling, "protection"),
        };
    }
    // "next-n-divided" (Pollen Remedy, issue #1955) — the same absorbed-damage
    // scalar as "next-n", just spread over several targets. `total` mirrors
    // `divideAsChosen.total` (number | "X" | "X+1"), the exact vocabulary
    // `dealDamageDividedAsChosen`'s valuer already resolves, so reuse it.
    if (op.mode === "next-n-divided") {
        const { amount, scaling } =
            typeof op.total === "number"
                ? ctx.value(op.total)
                : ctx.value({ X: true });
        const total = op.total === "X+1" ? amount + 1 : amount;
        return {
            points: priced(ctx, "lifeSwing", total),
            tags: tagScaling(scaling, "protection").concat(["targeted"]),
        };
    }
    // "all-combat" (Fog) / "combat-to-and-by" (Maze of Ith) /
    // "all-from-source" (Falling Timber, Rith's Charm) / "all-from-matching"
    // (Radiant Kavu) / "all-to-matching" (Divine Light, issue #3810) /
    // "next-from-source" (Circle of Protection, issue #5601) — no scalar
    // amount, a flat defensive shield. The recipient-scoped mode joins the
    // fall-through on purpose: like its source-scoped mirror it absorbs
    // without limit for the turn, so there is no printed number to price.
    // "next-from-source" absorbs ONE event of any size from the chosen
    // source — again no printed number — and is the shield the Circle of
    // Protection cycle's former `aiEffects` shadow priced through this very
    // branch (as `"all-from-source"`), so its value does not move.
    const shield: OpValue = {
        points: pricedFraction(
            ctx,
            "protection",
            PROTECTION_COMPLETENESS.flatPrevent
        ),
        tags: ["protection"],
    };
    // CR 615.5 — a "next-from-source" shield whose rider deals the prevented
    // amount back to the source's controller is worth both halves, as a
    // redirect is (`redirectDamage`): the damage stopped AND the same damage
    // dealt. Neither half has a printed number, so the dealt half is the
    // shield's own flat magnitude, priced as damage.
    if (op.mode === "next-from-source" && op.then !== undefined) {
        return {
            points:
                shield.points +
                pricedFraction(
                    ctx,
                    "damage",
                    PROTECTION_COMPLETENESS.flatPrevent
                ),
            tags: ["protection"],
        };
    }
    // CR 603.7b — a shield that also triggers on its own preventions
    // ("whenever damage … is prevented this way, you gain that much life")
    // is worth the shield PLUS its trigger body, valued like a
    // `delayedTrigger`'s: un-discounted, the body read on its own.
    if (op.mode !== "all-from-chosen-source" || !op.whenPrevented) {
        return shield;
    }
    return addValues(
        shield,
        valueEffectScript(op.whenPrevented.effects, ctx, scope)
    );
};

/** CR 614.9 (issue #3810) — a redirect MOVES damage rather than erasing it,
 *  so it is priced as both halves of what it does: `amount` points of damage
 *  the caster's side stops taking (`lifeSwing`, the same scalar `"next-n"`
 *  prevention uses) and `amount` points the destination does take (`damage`).
 *  Pricing only the shield half would make Captain's Maneuver read as a
 *  strictly worse Healing Salve, which is how a two-sided card ends up never
 *  cast. Both halves scale with the SAME announced budget, so one `ctx.value`
 *  call feeds both and the scaling tag is emitted once. */
const redirectDamage: Valuer<"redirectDamage"> = (op, ctx) => {
    const { amount, scaling } = ctx.value(op.amount);
    return {
        points:
            priced(ctx, "lifeSwing", amount) + priced(ctx, "damage", amount),
        tags: tagScaling(scaling, "protection").concat(["targeted"]),
    };
};

const putBack: Valuer<"putBack"> = (op, ctx) => {
    const { amount, scaling } = ctx.value(op.count);
    return {
        points: amount * PUT_BACK_PER_CARD,
        tags: tagScaling(scaling, "cardAdvantage"),
    };
};

// Sylvan Library's ranged 0..N "drawn this turn" topdeck-or-pay pick — a
// card-SELECTION upside over the `max` pool (smaller per-card than `putBack`
// since it's gated behind an optional per-card life cost, not a free
// reorder). The life the player MIGHT pay is not netted out (an approximate,
// context-free heuristic like every other valuer here).
const rangedTopdeck: Valuer<"rangedTopdeck"> = (op, ctx) => {
    const { amount, scaling } = ctx.value(op.max);
    return {
        points: amount * RANGED_TOPDECK_PER_CARD,
        tags: tagScaling(scaling, "cardAdvantage"),
    };
};

const regenerate: Valuer<"regenerate"> = (op, ctx) => ({
    points: priced(ctx, "protection"),
    tags: isAnnouncedTarget(op.target)
        ? ["protection", "targeted"]
        : ["protection"],
});

// CR 702.26b (issue #4573) — phasing a permanent out takes it off the board
// until its controller's next untap step and brings it back untouched: a
// temporary answer, priced as the `tempo` of a bounce (no recast to pay, but
// no card lost either), on the best legal victim on the current board.
const phaseOut: Valuer<"phaseOut"> = (op, ctx) => ({
    points: pricedFraction(
        ctx,
        "tempo",
        RETURN_COMPLETENESS.hand,
        victimUnitsFor(op.target, ctx)
    ),
    tags: isAnnouncedTarget(op.target)
        ? ["tempo", "targeted"]
        : ["tempo", "board-scaling"],
});

// The inverse of `regenerate`: strip a creature's regeneration for the turn —
// an offensive removal-enabler (it lets a companion destroy/damage stick), so
// it is worth a fraction of a full removal, not a defensive `protection` unit.
const PREVENT_REGEN_VALUE = 25;

const preventRegeneration: Valuer<"preventRegeneration"> = (op) => ({
    points: PREVENT_REGEN_VALUE,
    tags: isAnnouncedTarget(op.target)
        ? ["boardRemoval", "targeted"]
        : ["boardRemoval"],
});

// CR 701.14a — a fight is priced by the exchange the announced pair makes:
// the lens reads both combatants' effective P/T (`fightUnits`), so a victim
// only counts when the fighter's damage is lethal to it and the fighter's own
// loss is charged when the victim's is lethal back. Where the lens cannot read
// the pair (no board, a modal card, an ability site), it falls back to the
// `fight` completeness of the best legal victim of `other` — never a zero.
const fight: Valuer<"fight"> = (op, ctx) => {
    const creatureSlot = announcedSlot(op.creature);
    const otherSlot = announcedSlot(op.other);
    const exchange =
        creatureSlot !== undefined && otherSlot !== undefined
            ? ctx.latent.fightUnits?.(creatureSlot, otherSlot)
            : undefined;
    return {
        points:
            exchange !== undefined
                ? pricedFraction(
                      ctx,
                      "boardRemoval",
                      REMOVAL_COMPLETENESS.destroy,
                      exchange
                  )
                : pricedFraction(
                      ctx,
                      "boardRemoval",
                      REMOVAL_COMPLETENESS.fight,
                      victimUnitsFor(op.other, ctx)
                  ),
        tags: isAnnouncedTarget(op.other)
            ? ["boardRemoval", "targeted"]
            : ["boardRemoval"],
    };
};

// CR 614.1a — "if it would die this turn, exile it instead" (issue #1095).
// A graveyard-denial rider, not removal in itself: it only pays off when the
// creature actually dies this turn, and what it buys is the recursion the
// opponent would otherwise get. Valued alongside `preventRegeneration` — the
// other half of the same "make this removal stick" sentence — rather than as
// a removal spell in its own right.
const EXILE_ON_DEATH_VALUE = 25;

const exileOnDeath: Valuer<"exileOnDeath"> = (op) => ({
    points: EXILE_ON_DEATH_VALUE,
    tags: isAnnouncedTarget(op.target)
        ? ["boardRemoval", "targeted"]
        : ["boardRemoval"],
});

// CR 614.1a (issue #8165) — a rider on the permanent's own return (Unearth):
// the permanent is already gone at the next end step, and what the rider adds,
// denying a later recursion, is a stake this model does not price. Zero, not
// `EXILE_ON_DEATH_VALUE`: no removal is aimed at an opposing creature here.
const exileOnLeave: Valuer<"exileOnLeave"> = () => ({
    points: 0,
    tags: [],
});

// CR 615.12 / 614.9 (issue #2231) — "damage dealt to that creature this turn
// can't be prevented or dealt instead to another permanent or player". Like
// `exileOnDeath`, a rider that makes removal STICK rather than removal in its
// own right: it only pays off if damage is actually aimed at the creature this
// turn, and what it buys is the Fog / Circle of Protection / Jade Monolith the
// defender would otherwise spend. Valued a shade under `exileOnDeath` because
// the graveyard denial that Op buys is unconditional once the creature dies,
// whereas this one is dead weight in a turn with no damage in it.
const DAMAGE_LOCK_VALUE = 20;

const lockDamage: Valuer<"lockDamage"> = (op) => ({
    points: DAMAGE_LOCK_VALUE,
    tags: isAnnouncedTarget(op.target)
        ? ["boardRemoval", "targeted"]
        : ["boardRemoval"],
});

// CR 615.12 (issue #3303) — the GAME-scoped lock (Stomp: "Damage can't be
// prevented this turn").
//
// Priced as a FLOOR, well under `lockDamage`'s 20 and an order under a Fog,
// because unlike either of those its payoff is conditional on something this
// context-free valuer cannot see: a prevention effect the opponent actually
// has. On the boards where nothing can prevent damage — most of them — the Op
// is worth exactly nothing, and it never removes anything by itself. Pricing it
// near a burn spell's own damage is the concrete failure to avoid: at 25 a
// 2-damage Stomp out-scores a 3-damage Lightning Bolt on an empty board, which
// is a preference this Op has not earned. The realized value comes from the
// search seeing the damage actually land, not from this scalar.
//
// Tagged `disruption`, not `damage`: the Op deals none. What it takes away is
// the defender's ABILITY to act (the Fog, the Circle of Protection, the Jade
// Monolith, protection's damage leg), which is exactly that dimension.
const DAMAGE_PREVENTION_SUPPRESSION_VALUE = 8;

const suppressDamagePrevention: Valuer<"suppressDamagePrevention"> = () => ({
    points: DAMAGE_PREVENTION_SUPPRESSION_VALUE,
    tags: ["disruption"],
});

// Source-side combat-damage neutralization (Warning / Restrain): the marked
// creature deals 0 combat damage this turn — a single-creature defensive shield
// worth a fraction of a full Fog (which stops the whole combat).
const MARK_ASSIGNS_NO_COMBAT_DAMAGE_VALUE = 40;
const markAssignsNoCombatDamage: Valuer<"markAssignsNoCombatDamage"> = (
    op
) => ({
    points: MARK_ASSIGNS_NO_COMBAT_DAMAGE_VALUE,
    tags: isAnnouncedTarget(op.target)
        ? ["protection", "targeted"]
        : ["protection"],
});

const restrictActivation: Valuer<"restrictActivation"> = () => ({
    points: RESTRICT_ACTIVATION_VALUE,
    tags: ["disruption"],
});

const restrictLandPlay: Valuer<"restrictLandPlay"> = () => ({
    points: RESTRICT_LAND_PLAY_VALUE,
    tags: ["disruption"],
});

// CR 119.7 — a game-long lock (CR 611.2a) outweighs a "this turn" one
// (CR 514.2, issue #11229), which denies only the gains of one turn.
const restrictLifeGain: Valuer<"restrictLifeGain"> = (op) => ({
    points:
        op.duration === "turn"
            ? RESTRICT_LIFE_GAIN_THIS_TURN_VALUE
            : RESTRICT_LIFE_GAIN_VALUE,
    tags: ["disruption"],
});

// CR 305.2 — "you may play an additional land" is the recipient's ramp; the
// same grant handed to an opponent is theirs, so it is signed by recipient.
const grantExtraLandDrops: Valuer<"grantExtraLandDrops"> = (op, ctx) => ({
    points:
        EXTRA_LAND_DROP_VALUE *
        op.count *
        (ctx.isSelf(op.player, "self") ? 1 : -1),
    tags: ["ramp"],
});

// CR 400.11b — "you may play a card you own from outside the game this turn"
// is one card the recipient chooses from a pool the valuer cannot see:
// priced like `bringFromOutsideGame` (one card of advantage at its yield per
// play), signed by recipient.
const grantOutsideGamePlays: Valuer<"grantOutsideGamePlays"> = (op, ctx) => ({
    points: priced(
        ctx,
        "cardAdvantage",
        op.count * (ctx.isSelf(op.player, "self") ? 1 : -1)
    ),
    tags: ["cardAdvantage"],
});

const restrictCasting: Valuer<"restrictCasting"> = () => ({
    points: RESTRICT_CASTING_VALUE,
    tags: ["disruption"],
});

const grantCastTiming: Valuer<"grantCastTiming"> = () => ({
    // A "cast sorcery spells as though they had flash" self-grant (Teferi +1) —
    // a modest tempo/flexibility gain, not board impact. Valued low.
    points: GRANT_CAST_TIMING_VALUE,
    tags: ["tempo"],
});

const reduceSpellCostThisTurn: Valuer<"reduceSpellCostThisTurn"> = (
    op,
    ctx
) => {
    // CR 601.2f (issue #3340, Urza +2) — a floating "spells you cast this turn
    // cost {N} less" reduction. Only the GENERIC portion of `amount` ever
    // reduces anything (coloured pips are immovable at 601.2f), so that is the
    // whole magnitude; a `{}`-shaped amount is rejected by the validator and
    // cannot reach here.
    // `FixedGenericReduction` (`cards/types.ts`) already narrows `amount` to
    // generic-only with no variable `{X}` marker — coloured pips and `X: "X"`
    // are a compile error at the card and a validator rejection anywhere else
    // — so both slots are plain numbers here and the generic total is their
    // sum (`normalizeManaCost` folds `generic` into `X` the same way).
    const generic = (op.amount.X ?? 0) + (op.amount.generic ?? 0);
    // Priced at HALF a ramped mana rather than the full `addMana` rate: a
    // ritual's mana is in the pool and spendable on anything, while this
    // reduction only pays out if a MATCHING spell is actually cast before
    // cleanup — a contingency the context-free scalar cannot see. `ramp` is
    // the honest basis dimension (mana efficiency), `tempo` the secondary one.
    return {
        points: pricedFraction(ctx, "ramp", { num: 1, den: 2 }, generic),
        tags: ["ramp", "tempo"],
    };
};

const grantSpellManaSubstitution: Valuer<
    "grantSpellManaSubstitution"
> = () => ({
    // CR 609.4b — "for one spell this turn you may spend mana as though it were
    // mana of any type" (North Star). Buys COLOUR FLEXIBILITY for one cast, not
    // extra mana and not board impact: per CR 609.4b the cost is unchanged, so
    // the gain is exactly the off-colour spell it unlocks. Valued alongside the
    // other one-shot casting permissions rather than as ramp.
    points: GRANT_SPELL_MANA_SUBSTITUTION_VALUE,
    tags: ["tempo"],
});

const grantManaSubstitution: Valuer<"grantManaSubstitution"> = () => ({
    // CR 609.4b — "until end of turn, you may spend white mana as though it
    // were mana of any color" (False Dawn). Colour flexibility for every cost
    // the player pays this turn — the one-shot sibling's value, slightly more
    // for the wider scope. Not ramp: the cost and the mana are unchanged.
    points: GRANT_MANA_SUBSTITUTION_VALUE,
    tags: ["tempo"],
});

const replaceManaProductionColor: Valuer<
    "replaceManaProductionColor"
> = () => ({
    // CR 614.1a — "spells and abilities you control that would add colored mana
    // instead add that much white mana" (False Dawn). No mana gained or lost,
    // only its colour narrowed: on its own a small COST to the recipient's
    // colour flexibility, which the printed card offsets with the
    // `grantManaSubstitution` beside it. Priced as nothing so the pairing nets
    // to the substitution's value and the card is cast for its cantrip.
    points: 0,
    tags: ["tempo"],
});

const restrictCombat: Valuer<"restrictCombat"> = (op, ctx) => {
    // "cant-attack-all" (CR 508.1c, issue #2002 — Orim's Chant's kicked mode)
    // is the GAME-scoped mode: EVERY creature (both players') can't attack,
    // no `target` to read. Mechanically a Fog by another door — no combat
    // damage happens this turn — so it is priced on the SAME scale as
    // `preventDamage`'s "all-combat" mode rather than a bespoke constant.
    if (op.restriction === "cant-attack-all") {
        return {
            points: pricedFraction(
                ctx,
                "protection",
                PROTECTION_COMPLETENESS.flatPrevent
            ),
            tags: ["protection"],
        };
    }
    // "cant-block-all" (CR 509.1b / 611.2c — Chaos) is the other GAME-scoped
    // mode: no creature can block this turn, so every attacker connects. An
    // evasion grant to the whole attacking side rather than a Fog, so it is
    // priced on the `"cant-be-blocked"` evasion scale below.
    if (op.restriction === "cant-block-all") {
        return { points: priced(ctx, "evasion"), tags: ["evasion"] };
    }
    // "cant-be-blocked" (CR 509.1b) is the evasion side — an offensive buff to
    // YOUR creature (it connects), not disruption of an opponent's board. Value
    // and tag it like a keyword-evasion grant, not soft removal.
    if (op.restriction === "cant-be-blocked") {
        return {
            points: priced(ctx, "evasion"),
            tags: isAnnouncedTarget(op.target)
                ? ["evasion", "targeted"]
                : ["evasion"],
        };
    }
    // "must-block" (CR 509.1c, issue #3713) forces an OPPONENT's creature into
    // one named block: a smaller lever than removal, but the same board-
    // disruption family, so it shares the flat `cant-block` price and tags.
    return {
        points: RESTRICT_COMBAT_VALUE,
        tags: isAnnouncedTarget(op.target)
            ? ["boardRemoval", "targeted"]
            : ["boardRemoval"],
    };
};

// Island Sanctuary's player-scoped "can't be attacked except by flying/
// islandwalk" protection — a broad defensive effect, but tempered vs.
// `restrictCombat`'s per-creature `cant-attack` (RESTRICT_COMBAT_VALUE)
// because it only stops GROUND attackers, not evasive ones.
const restrictAttackers: Valuer<"restrictAttackers"> = (_op, ctx) => ({
    points: pricedFraction(
        ctx,
        "protection",
        PROTECTION_COMPLETENESS.evasionGatedAttacks
    ),
    tags: ["protection"],
});

// "You gain protection from everything until your next turn" (The One Ring,
// CR 702.16b/e/i) — the strongest defensive Op in the vocabulary: it blanks
// EVERY damage source and every targeted removal/burn aimed at the player for
// a full turn cycle, with no evasion carve-out to play around (contrast
// `restrictAttackers`, which only stops ground attackers).
const setProtectionFromEverything: Valuer<"setProtectionFromEverything"> = (
    _op,
    ctx
) => ({
    points: pricedFraction(
        ctx,
        "protection",
        PROTECTION_COMPLETENESS.fromEverything
    ),
    tags: ["protection"],
});

// "You gain hexproof / shroud until end of turn" (CR 611.2a) — the player
// can't be targeted for the rest of the turn: blanks targeted burn and discard
// aimed at them, but no combat damage and nothing untargeted.
const grantPlayerKeyword: Valuer<"grantPlayerKeyword"> = (_op, ctx) => ({
    points: pricedFraction(
        ctx,
        "protection",
        PROTECTION_COMPLETENESS.playerUntargetableThisTurn
    ),
    tags: ["protection"],
});

// "Spells you control can't be countered this turn" (CR 611.2c / 101.2) —
// the player's spells this turn ignore an instruction to counter them: blanks
// counterspells, but prevents no damage and shields no permanent.
const grantSpellCounterImmunity: Valuer<"grantSpellCounterImmunity"> = (
    _op,
    ctx
) => ({
    points: pricedFraction(
        ctx,
        "protection",
        PROTECTION_COMPLETENESS.spellsUncounterableThisTurn
    ),
    tags: ["protection"],
});

// Tamiyo, Seasoned Scholar's +2 ("Until your next turn, whenever a creature
// attacks you or a planeswalker you control, it gets -1/-0 until end of
// turn", CR 606 / 603.7a, issue #2385) is now a real `delayedTrigger` +
// `pump` composition (no dedicated Op) — its value is the generic
// `delayedTrigger` valuer's recursion into the nested Effect Script below
// (`valueEffectScript`), which prices the inline `pump -1/-0` the same as
// any other `pump` Op. No per-card valuer needed.

const reveal: Valuer<"reveal"> = () => ZERO_OP_VALUE;

// A private look at a random hand card grants information, no board material.
const lookRandomHand: Valuer<"lookRandomHand"> = () => ZERO_OP_VALUE;

// A private look at a whole hand grants information, no board material —
// identical valuation to its one-random-card sibling above. (The Bot does not
// yet model hidden-information advantage; when it does, both look Ops and the
// public `reveal` above become one family, which is why all three sit on the
// same ZERO_OP_VALUE rather than each guessing a number.)
const lookHand: Valuer<"lookHand"> = () => ZERO_OP_VALUE;

// Issue #1702 — a random pick that only BINDS: no card moves, so
// the value lives entirely in the Op that consumes the picks (the `moveZone`
// reading the binding), which its own valuer prices.
const selectAtRandom: Valuer<"selectAtRandom"> = () => ZERO_OP_VALUE;

// The selection belongs to whoever DECIDES the order: the library's owner on
// a CR 701.22 scry, `chooser` on a CR 701.29 fateseal. The caster deciding —
// its own scry, or a fateseal of the opponent — is worth the selection; the
// opponent deciding — its own scry, or a fateseal of the caster's library —
// is the same selection handed across the table, worth as much less. A set
// `chooser` is by the field's contract NOT the owner: a literal seat names the
// decider outright, and an announced `chooser` slot is the seat other than
// the resolved owner, so it needs no reading of its own.
const scryReorder: Valuer<"scryReorder"> = (op, ctx) => {
    const { amount, scaling } = ctx.value(op.count);
    return {
        points:
            amount *
            SCRY_PER_CARD_VALUE *
            (casterDecidesOrder(op, ctx) ? 1 : -1),
        tags: tagScaling(scaling, "cardAdvantage"),
    };
};

function casterDecidesOrder(
    op: OpOf<"scryReorder">,
    ctx: GroundingContext
): boolean {
    if (op.chooser === undefined) return ctx.isSelf(op.player, "self");
    if (op.chooser === "controller") return true;
    if (op.chooser === "opponent") return false;
    return !ctx.isSelf(op.player, "opponent");
}

const setColor: Valuer<"setColor"> = () => ZERO_OP_VALUE;

// A text change (CR 612.1, layer 3) is the colour change's sibling: it only
// re-aims ANOTHER effect's words (protection, a landwalk, a colour-matters
// filter), so it carries no material worth of its own.
const addTextChange: Valuer<"addTextChange"> = () => ZERO_OP_VALUE;

const setSubtype: Valuer<"setSubtype"> = () => ZERO_OP_VALUE;

// A card-type SET (CR 205.1a layer 4) carries no material worth on its own —
// it changes WHAT the permanent is, not how much board it represents. Like
// `setColor` / `addSubtype` / `setSubtype` above it is a pure enabler, and the
// composed effect's worth is carried by the Ops it is paired with (Oko's
// `loseAllAbilities` + `setBasePT`). ZERO rather than an invented magnitude.
const setCardTypes: Valuer<"setCardTypes"> = () => ZERO_OP_VALUE;

// A card-type ADD (CR 205.1b layer 4, issue #3725) is the same pure enabler as
// `setCardTypes` / `addSubtype`: becoming an artifact changes what the
// permanent IS (what an artifact-matter card or removal can see), not how much
// board it represents. ZERO rather than an invented magnitude.
const addCardType: Valuer<"addCardType"> = () => ZERO_OP_VALUE;

// Stripping every ability (CR 613.1f layer 6) is a NEUTRALIZE: the permanent
// stays on the battlefield but stops doing anything it was printed to do —
// the same shape the `setBasePT` shrink is valued as (a targeted soft removal
// that leaves a body behind), not a hard `destroy`. Worth a little MORE than a
// P/T set, because it also takes away evasion, protection, activated engines
// and triggers rather than only combat stats.
const loseAllAbilities: Valuer<"loseAllAbilities"> = (op) => ({
    points: LOSE_ALL_ABILITIES_VALUE,
    tags: isAnnouncedTarget(op.target)
        ? ["boardRemoval", "targeted"]
        : ["boardRemoval"],
});

// Same neutralize shape as `loseAllAbilities` above, but SOURCE-KEYED
// (Tishana's Tidebinder, issue #1562: "for as long as this creature remains
// on the battlefield") rather than indefinite. `target` is always an
// ANNOUNCED slot here (`EffectTargetRef` — the counter-then-rider template
// never uses a `$ref`/`$source`/forEach form), so the `targeted` tag is
// unconditional, unlike `loseAllAbilities`'s `isAnnouncedTarget` branch.
// Valued identically to the indefinite form: the bot has no cheap way to
// weigh "reverts when the source dies" against "never reverts", and a slight
// over-valuation of a temporary strip is far safer than the alternative
// failure mode — undervaluing it and handing the opponent's removal target
// away for free.
const loseAllAbilitiesWhileSourceRemains: Valuer<
    "loseAllAbilitiesWhileSourceRemains"
> = () => ({
    points: LOSE_ALL_ABILITIES_VALUE,
    tags: ["boardRemoval", "targeted"],
});

const shuffleSelfIntoLibrary: Valuer<"shuffleSelfIntoLibrary"> = () => ({
    points: SHUFFLE_SELF_VALUE,
    tags: ["recursion"],
});

// CR 608.2n — the resolving spell goes back to its owner's (= its caster's,
// in every case the engine reaches) hand instead of the graveyard: the card
// is cast again later, one card of advantage like `draw` 1.
const returnSelfToHand: Valuer<"returnSelfToHand"> = (_op, ctx) => ({
    points: priced(ctx, "cardAdvantage", 1),
    tags: ["cardAdvantage", "recursion"],
});

const tapUntap: Valuer<"tapUntap"> = (op) => ({
    points: TAP_UNTAP_VALUE,
    tags: isAnnouncedTarget(op.target) ? ["tempo", "targeted"] : ["tempo"],
});

const skipNextUntap: Valuer<"skipNextUntap"> = (op) => ({
    points: SKIP_UNTAP_VALUE,
    tags: isAnnouncedTarget(op.target) ? ["tempo", "targeted"] : ["tempo"],
});

// CR 502.3 (issue #5509) — the permanent goes back to its owner's hand at the
// controller's next untap step: a delayed COST (the land is lost for a turn
// cycle), so it prices as a tempo hit at the same magnitude as a lock.
const returnToHandAtNextUntap: Valuer<"returnToHandAtNextUntap"> = (op) => ({
    points: SKIP_UNTAP_VALUE,
    tags: isAnnouncedTarget(op.target) ? ["tempo", "targeted"] : ["tempo"],
});

// CR 504.1 / 500.8 (issue #1097 — Elfhame Sanctuary's "you skip your draw
// step this turn"). Signs by direction, same discipline as `sacrifice`
// (issue #1521): the one shipped card self-targets via the plain
// `"controller"` literal, and there the skip is the DOWNSIDE half of a
// value exchange (a land fetched into hand, paid for by forfeiting this
// turn's draw) — a real cost, valued negatively with a `self-cost` tag. Any
// OTHER player selector (`"opponent"`, an announced target slot, a
// `controllerOf` ref) denies someone else's draw instead — turn-based card
// denial, valued like the `disruption`-tagged Ops (`restrictActivation`/
// `restrictCasting`) just above.
const skipDrawStepThisTurn: Valuer<"skipDrawStepThisTurn"> = (op) => {
    if (op.player === "controller") {
        return {
            points: SKIP_DRAW_STEP_SELF_VALUE,
            tags: ["cardAdvantage", "self-cost"],
        };
    }
    return {
        points: SKIP_DRAW_STEP_DISRUPTION_VALUE,
        tags: ["disruption"],
    };
};

const unlockHalf: Valuer<"unlockHalf"> = (op) => ({
    points: UNLOCK_HALF_VALUE,
    tags: isAnnouncedTarget(op.target) ? ["pump", "targeted"] : ["pump"],
});

const lockHalf: Valuer<"lockHalf"> = (op) => ({
    points: LOCK_HALF_VALUE,
    tags: isAnnouncedTarget(op.target)
        ? ["boardRemoval", "targeted"]
        : ["boardRemoval"],
});

const transform: Valuer<"transform"> = (op) => ({
    points: TRANSFORM_VALUE,
    tags: isAnnouncedTarget(op.target) ? ["pump", "targeted"] : ["pump"],
});

const exileAndReturnTransformed: Valuer<"exileAndReturnTransformed"> = (
    op
) => ({
    points: EXILE_RETURN_TRANSFORMED_VALUE,
    tags: isAnnouncedTarget(op.target) ? ["pump", "targeted"] : ["pump"],
});

const unattach: Valuer<"unattach"> = () => ZERO_OP_VALUE;

/** CR 701.21a + CR 400.7 (issue #7206) — one artifact traded for a graveyard
 *  card of the same player. Which pairing is worth making is the DIFFERENCE
 *  between the two cards, read off the board: the bot reaches the swap through
 *  the target-tuple enumeration, which scores each pairing. What the leaf
 *  prices is the swap the activator chooses, read as their own: its two halves
 *  as their own Ops price them — the card returned as a reanimation
 *  (`moveZonePoints`, one `recursion` unit), the permanent given up as a
 *  sacrifice of one's own (`SAC_SELF_COST`). Read at zero, a permanent whose
 *  ability is this swap was worth no more than its body. */
const sacrificeAndReturn: Valuer<"sacrificeAndReturn"> = (op, ctx) => ({
    points: ctx.latent.weights.recursion + SAC_SELF_COST,
    tags: isAnnouncedTarget(op.returned)
        ? ["recursion", "targeted"]
        : ["recursion"],
});

/** CR 701.42a (issue #3341) — two permanents traded for their combined face.
 *  What that is worth is the difference between the boards, which only the
 *  search can read (PRD #3227 call 4), so the leaf prices it neutral: a flat
 *  bonus would make the Bot meld on boards where the two halves are better. */
const meld: Valuer<"meld"> = () => ZERO_OP_VALUE;

const winGame: Valuer<"winGame"> = () => ({
    points: WIN_GAME_VALUE,
    tags: [],
});

/** CR 104.3e — the mirror of `winGame`: the game lost is the whole stake, so
 *  the sentinel's magnitude, negative when the loser is the script's own
 *  controller. A GATED loss (the Pact's "if you don't pay") is stripped from
 *  the `if` walk like a gated win (`withoutConditionalGameEnd`). */
const loseGame: Valuer<"loseGame"> = (op, ctx) => ({
    points: ctx.isSelf(op.player, "opponent")
        ? -WIN_GAME_VALUE
        : WIN_GAME_VALUE,
    tags: [],
});

/** The full Op dispatch table — one valuer per non-structural implemented Op
 *  (charter Ops from issue #1426, backfilled Ops from issues #1430 and
 *  #1515). Keyed by Op name exactly like `OP_EXECUTORS`. Kept a `Partial`
 *  over the Op union: the coverage guard proves every OTHER implemented Op is
 *  a structural construct — the backfill allowlist is empty (issue #1515). */
export const OP_VALUERS: {
    [K in EffectOp["op"]]?: Valuer<K>;
} = {
    // Charter Ops (issue #1426).
    dealDamage,
    dealDamageDividedAsChosen,
    dealDamageToEach,
    distributeCountersAsChosen,
    draw,
    bringFromOutsideGame,
    gainLife,
    loseLife,
    destroy,
    exile,
    exileSelf,
    exileWithAttachments,
    airbend,
    returnExiledForSource,
    captureBinding,
    recallCapturedBinding,
    counter,
    moveSpellFromStack,
    retarget,
    gainControlOfSpell,
    copyResolvingSpell,
    copySpell,
    mayPay,
    forage,
    payVariableMana,
    chooseNumber,
    bidLife,
    coinFlipSeries,
    sacrifice,
    moveZone,
    createToken,
    pump,
    counters,
    removeAnyCounter,
    moveCounters,
    setLevel,
    monstrosity,
    becomePrepared,
    becomeSaddled,
    becomeSolved,
    // Backfilled Ops (issue #1430).
    addMana,
    addManaOfProducedType,
    drainManaPool,
    addSubtype,
    animate,
    setBasePT,
    armGraveyardRedirect,
    attach,
    becomeMonarch,
    ringTempts,
    castDuringResolution,
    cascade,
    choice: choiceOp,
    createTokenCopy,
    becomeCopy,
    delayedTrigger,
    reflexiveTrigger,
    digMatchingToHand,
    lookDistribute,
    hideaway,
    manifestDread,
    cloak,
    revealAndCategorize,
    chooseCategorized,
    discard,
    discardAtRandom,
    randomExileToHand,
    selectAtRandom,
    divideIntoPiles,
    emblem,
    extraTurn,
    controlNextTurn,
    extraCombat,
    skipNextTurn,
    gainControl,
    addPlayerCounter,
    proliferate,
    grantAbility,
    loseAbility,
    grantCastFromExile,
    grantCastFromGraveyard,
    grantFlashback,
    grantGraveyardPlay,
    libraryLook,
    exileTopOfLibrary,
    mill,
    revealTopAndRoute,
    revealUntilMatch,
    explore,
    nameCard,
    chooseCreatureType,
    chooseLandType,
    vote,
    preventDamage,
    redirectDamage,
    markAssignsNoCombatDamage,
    putBack,
    rangedTopdeck,
    regenerate,
    phaseOut,
    preventRegeneration,
    fight,
    exileOnDeath,
    exileOnLeave,
    lockDamage,
    suppressDamagePrevention,
    restrictActivation,
    restrictLandPlay,
    restrictLifeGain,
    grantExtraLandDrops,
    grantOutsideGamePlays,
    restrictCasting,
    grantCastTiming,
    reduceSpellCostThisTurn,
    grantSpellManaSubstitution,
    grantManaSubstitution,
    replaceManaProductionColor,
    restrictCombat,
    restrictAttackers,
    setProtectionFromEverything,
    grantPlayerKeyword,
    grantSpellCounterImmunity,
    reveal,
    lookRandomHand,
    lookHand,
    scryReorder,
    setColor,
    addTextChange,
    setSubtype,
    setCardTypes,
    addCardType,
    loseAllAbilities,
    loseAllAbilitiesWhileSourceRemains,
    unlockHalf,
    lockHalf,
    shuffleSelfIntoLibrary,
    returnSelfToHand,
    tapUntap,
    skipNextUntap,
    returnToHandAtNextUntap,
    skipDrawStepThisTurn,
    transform,
    exileAndReturnTransformed,
    unattach,
    winGame,
    loseGame,
    meld,
    sacrificeAndReturn,
};

/** The structural constructs the WALKER handles by recursion — never a leaf
 *  valuer. They branch/iterate over nested Op lists (`if`.then/else,
 *  `forEach`.effects, `optionChoice`.modes,
 *  `coinFlip`.win/loss) rather than contributing intrinsic
 *  material. The coverage guard treats these as covered (they are
 *  exhaustively handled in `valueOp` below) — they belong on neither
 *  `OP_VALUERS` nor the backfill allowlist. */
export const STRUCTURAL_CONSTRUCTS = new Set<EffectOp["op"]>([
    "if",
    "forEach",
    "optionChoice",
    "coinFlip",
]);

/** The sum of two values — points add, tags union. Exported for the
 *  announce-time mode COMBINATION valuation (`cardScriptValue.ts`, issue
 *  #2265), whose chosen instances all resolve and so compose. */
export function addValues(a: OpValue, b: OpValue): OpValue {
    const tags = new Set<ValueTag>(a.tags.concat(b.tags));
    return { points: a.points + b.points, tags: [...tags] };
}

/** Value one Op under a grounding mode — dispatches structural constructs to
 *  recursive walks and leaf Ops to `OP_VALUERS`. An Op with no valuer
 *  (defensive default — every implemented Op has one since issue #1430
 *  emptied the backfill allowlist) contributes nothing. */
export function valueOp(
    op: EffectOp,
    ctx: GroundingContext,
    scope: ScriptScope = EMPTY_SCRIPT_SCOPE
): OpValue {
    switch (op.op) {
        case "if": {
            // Context-free assumes the effect happens — take the `then` branch;
            // the `else` (usually the "cost paid, nothing else" arm) is the
            // approximated path. A lens on a real board answers the predicate
            // for a held card (`predicateHolds`, `ai/heldPredicate.ts`): false
            // takes the `else`, or nothing.
            if (ctx.latent.predicateHolds?.(op.predicate) === false) {
                return op.else
                    ? valueEffectScript(
                          withoutConditionalGameEnd(op.else),
                          ctx,
                          scope
                      )
                    : ZERO_OP_VALUE;
            }
            // Issue #3292 — every structural recursion below INHERITS the
            // walk-local scope: Flash's `sacrifice` sits inside an `if.then`
            // whose `$picked` was bound at the top level, so a branch that
            // dropped the scope would leave the card that surfaced the bug
            // still priced as removal.
            const branch = valueEffectScript(
                withoutConditionalGameEnd(op.then),
                ctx,
                scope
            );
            // Issue #4470 — the probability exception to "assume the effect happens":
            // a branch gated on a `coinFlipSeries` landing at zero losses is
            // not certain, it is `0.5 ** count` (CR 705.1), and pricing it as
            // certain is what made Squee's Revenge's static hand-value beat
            // every real line of play (`evaluate.ts`'s `hand` term then never
            // let the search prefer casting it — see `ScriptScope`'s doc
            // comment). `undefined` — every OTHER `if` — takes the unscaled
            // branch verbatim, byte-identical to before.
            const probability = coinFlipSeriesWinProbabilityFor(
                op.predicate,
                scope
            );
            if (probability === undefined) return branch;
            return { points: branch.points * probability, tags: branch.tags };
        }
        case "forEach": {
            // CR 607.2a — the linked pile's return rides the source's own
            // leave trigger: never proactively chosen, and handing back what
            // the source exiled (usually the opponent's) is a wash. Neutral,
            // as the bundle return `returnExiledForSource` is.
            if (op.select.set === "exiledWithSource") return ZERO_OP_VALUE;
            const differential = eachPlayerDifferentialValue(op, ctx, scope);
            if (differential) return differential;
            const walked = readAsSweep(op, scope.namedSweeps);
            const swept = sweptForEachValue(walked, ctx, scope);
            if (swept) return swept;
            const { amount, scaling } = ctx.forEachCount(walked.select);
            const per = valueEffectScript(
                op.effects,
                ctx,
                withEachMember(scope, op.select)
            );
            const tags = scaling
                ? [...new Set<ValueTag>(per.tags.concat(["board-scaling"]))]
                : per.tags;
            return { points: per.points * amount, tags };
        }
        case "optionChoice": {
            // A modal spell is worth its BEST mode (the chooser picks it).
            let best = ZERO_OP_VALUE;
            const modeList = op.modes;
            for (let i = 0; i < modeList.length; i++) {
                const mode = modeList[i];
                const v = valueEffectScript(mode.effects, ctx, scope);
                if (v.points > best.points) best = v;
            }
            return best;
        }
        case "coinFlip": {
            // Even odds — the expected value of the two branches.
            const win = valueEffectScript(op.win.effects, ctx, scope);
            const loss = valueEffectScript(op.loss.effects, ctx, scope);
            return {
                points: (win.points + loss.points) / 2,
                tags: [...new Set<ValueTag>(win.tags.concat(loss.tags))],
            };
        }
        default: {
            const valuer = OP_VALUERS[op.op] as
                | ((
                      op: EffectOp,
                      ctx: GroundingContext,
                      scope: ScriptScope
                  ) => OpValue)
                | undefined;
            return valuer ? valuer(op, ctx, scope) : ZERO_OP_VALUE;
        }
    }
}

/** All Op names the walker handles WITHOUT a backfill entry — a leaf valuer or
 *  a structural construct. The coverage guard reads this to prove every
 *  implemented Op is either here or explicitly backfilled. */
export const VALUED_OR_STRUCTURAL: ReadonlySet<string> = new Set<string>([
    ...Object.keys(OP_VALUERS),
    ...STRUCTURAL_CONSTRUCTS,
]);

// ---------------------------------------------------------------------------
// Beneficence: the SIGN of an Op, for its RECIPIENT (issue #1888)
// ---------------------------------------------------------------------------
//
// `OP_VALUERS` answers "how much material is this Op worth to the CASTER". That
// is a magnitude and it is deliberately caster-relative: `destroy` is worth
// `DESTROY_VALUE` whoever the victim is. The bug class in issue #1888 needs the
// orthogonal axis — for the player on the RECEIVING end of this Op, is it a
// gift or an attack? Without it a beneficial aura's two candidate hosts (own
// land vs opponent's land) are indistinguishable and the pick is rollout noise
// (Wild Growth handed to the opponent).
//
// Zero per-card knowledge, by construction: the sign is a property of the Op
// name (plus, for the three parametrized Ops, the Op's own numeric/mode field),
// never of the card that uses it.
//
// `neutral` is the SAFE default and the deliberate answer for every Op whose
// sign genuinely depends on context (`moveZone` — bounce is harmful to a
// permanent's controller but a graveyard-to-hand move is a gift; `sacrifice` —
// the recipient chooses and it is routinely a cost the controller WANTS to
// pay). A `Partial` map with a neutral fallback fails OPEN into "no opinion",
// which costs a missed redirect, never a wrong one.
//
// It fails open, but no longer SILENTLY (issue #3006). Every implemented Op is
// on this table, is one of {@link PARAMETRIZED_BENEFICENCE_OPS}, or is a
// `STRUCTURAL_CONSTRUCTS` member — `opBeneficenceCensus.bot.test.ts` reds
// otherwise, and it reds again if a row written `"neutral"` has no comment
// above it. So `?? "neutral"` remains the runtime fallback while being
// unreachable for an implemented Op: a neutral sign is now a decision someone
// wrote down, not an omission nobody noticed. Writing those reasons is what
// found `revealAndCategorize` unsigned beside its signed twin `lookDistribute`,
// and `scryReorder` reading neutral on Jace, the Mind Sculptor's fateseal.

/** The sign of an Op's effect on the player it names / the controller of the
 *  object it names. Orthogonal to `OpValue.points` (a caster-relative
 *  magnitude). */
export type Beneficence = "beneficial" | "harmful" | "neutral";

/** Static sign per Op name. Ops whose sign depends on one of their OWN fields
 *  are resolved by {@link opBeneficence} instead and are deliberately absent
 *  here — {@link PARAMETRIZED_BENEFICENCE_OPS} is that list, and the census
 *  guard reads it so the two cannot drift apart. */
export const OP_BENEFICENCE: { [K in EffectOp["op"]]?: Beneficence } = {
    // ── Gifts to the recipient ────────────────────────────────────────────
    draw: "beneficial",
    // CR 400.11b — a card into its player's hand.
    bringFromOutsideGame: "beneficial",
    // CR 608.2n — the resolving spell back into its owner's hand instead of
    // the graveyard: a card regained by the resolving side, like a draw.
    returnSelfToHand: "beneficial",
    gainLife: "beneficial",
    // CR 709.5f — the permanent gains a door's rules text.
    unlockHalf: "beneficial",
    addMana: "beneficial",
    addManaOfProducedType: "beneficial",
    createToken: "beneficial",
    createTokenCopy: "beneficial",
    extraTurn: "beneficial",
    // CR 500.8 — names no recipient at all (an extra PHASE belongs to the turn,
    // so the beneficiary is always its active player, i.e. the resolving side).
    // Listed rather than left to the `?? "neutral"` fallback so the sign is a
    // recorded decision: there is no slot for a redirect reader to bite on, and
    // a silent absence would read as "sign genuinely context-dependent".
    extraCombat: "beneficial",
    regenerate: "beneficial",
    // CR 717.2a (issue #3234) — a level is only ever GAINED, and gaining one
    // only ever ADDS the abilities printed in that section; there is no clause
    // on a Class that takes something away at a higher level. The recipient is
    // the Class itself, i.e. its controller, so a redirect reader that lands on
    // this Op is looking at a gift.
    setLevel: "beneficial",
    // CR 701.37a (issue #3217) — +1/+1 counters and a designation on the
    // permanent itself, nothing taken away: a gift to its controller, the
    // `setLevel` reasoning exactly.
    monstrosity: "beneficial",
    becomePrepared: "beneficial",
    // CR 702.171a — a designation on the permanent itself, nothing taken
    // away: a gift to its controller, the `setLevel` reasoning exactly.
    becomeSaddled: "beneficial",
    // CR 720.3a — the Case only ever gains the abilities of its own "Solved"
    // section: a gift to its controller, the `setLevel` reasoning exactly.
    becomeSolved: "beneficial",
    // CR 122.5 / 122.8 (issue #11428) — the recipient is `onto`, which only
    // GAINS counters. Every printed carrier names "target creature you
    // control" or the source itself, and the kinds that ride (+1/+1,
    // loyalty, charge) are the recipient's own resources: a gift.
    moveCounters: "beneficial",
    // CR 614.9 (issue #3810) — the sign is genuinely neutral AT THIS
    // AXIS, and not for want of a decision: a redirect conserves the
    // stake. It takes exactly as much off the recipient it shields as it
    // puts on the one it hits, so no single per-Op sign describes it, and
    // a flat one would mislabel whichever of its two announced slots it
    // did not mean. The real, opposite signs are carried PER SLOT by
    // `SPLIT_SIGN_OPS` in `beneficence.ts`, which runs before this table
    // is consulted; this row is what the census reads.
    redirectDamage: "neutral",
    becomeMonarch: "beneficial",
    ringTempts: "beneficial",
    grantCastFromExile: "beneficial",
    grantCastFromGraveyard: "beneficial",
    grantFlashback: "beneficial",
    randomExileToHand: "beneficial",
    grantGraveyardPlay: "beneficial",
    grantCastTiming: "beneficial",
    // CR 601.2f (issue #3340) — a discount on the RECIPIENT's own future
    // casts. "Spells YOU cast" makes the player named by the Op the sole
    // beneficiary, with no cost paid by anyone, so a redirect reader landing
    // here is looking at a gift.
    reduceSpellCostThisTurn: "beneficial",
    grantSpellManaSubstitution: "beneficial",
    // CR 609.4b (issue #3811) — colour flexibility for the recipient's own
    // payments, paid for by no one.
    grantManaSubstitution: "beneficial",
    // CR 614.1a (issue #3811) — narrows the recipient's produced mana to one
    // colour; aimed at an opponent it would be a mana-screw lock.
    replaceManaProductionColor: "harmful",
    castDuringResolution: "beneficial",
    // CR 702.85a (issue #3216) — a free extra spell for the cascading spell's
    // own controller. The buried remainder is a real cost, but it is paid by
    // the same player who takes the gift and never redirects the stake.
    cascade: "beneficial",
    returnExiledForSource: "beneficial",
    setProtectionFromEverything: "beneficial",
    grantPlayerKeyword: "beneficial",
    grantSpellCounterImmunity: "beneficial",
    restrictAttackers: "beneficial",
    emblem: "beneficial",
    // CR 712 / 400.7 (issue #2380) — the ORI flip-walker template: the
    // permanent's OWNER gets it back, upgraded to its planeswalker face. Always
    // a gift to the recipient, even though the intervening exile is a real zone
    // change (the in-place `transform` Op stays unlisted/neutral — its sign is
    // genuinely ambiguous, since a werewolf can be flipped either way).
    exileAndReturnTransformed: "beneficial",
    lookDistribute: "beneficial",
    // CR 701.20a / 401.4 (issue #3006) — the deliberate DETERMINISTIC sibling
    // of `lookDistribute` above, sharing its vocabulary and its semantics
    // (Atraxa): the cards `player` keeps come out of `player`'s OWN library and
    // into `player`'s hand, and a revealed card matching no category can only
    // go to `destination` — it is never taken by anybody else. Same recipient,
    // same direction, so the same sign; leaving the sibling of a signed Op
    // unlisted is exactly the asymmetry this census exists to close.
    revealAndCategorize: "beneficial",
    hideaway: "beneficial",
    // CR 701.62a (issue #2072) — the manifesting player gets a 2/2 creature
    // under their control out of their OWN library, and only their own
    // library's two cards move. Never a downside to that player.
    manifestDread: "beneficial",
    // CR 701.58a (issue #11962) — the cloaking player gets a 2/2 ward {2}
    // creature under their control out of their OWN library. Never a downside
    // to that player.
    cloak: "beneficial",
    // CR 701.34a (issue #10532) — the proliferator CHOOSES every object that
    // gets a counter ("any number", none included), so nothing it does is
    // forced on them: an unwanted counter is simply not chosen.
    proliferate: "beneficial",
    digMatchingToHand: "beneficial",
    // CR 701.44 (issue #2376) — every branch of Explore hands the exploring
    // permanent's CONTROLLER something: a land into their hand, or a +1/+1
    // counter plus a look at their own next draw. Never a downside, so never
    // left to the `?? "neutral"` fallback — "target creature you control
    // explores" pointed at an opponent's board is a gift, the Wild Growth
    // shape `gre/ai/beneficence.ts` exists to catch.
    explore: "beneficial",
    // CR 701.20a (issue #2707) — every `RevealRouteDestination` the match leg
    // can name gets the RECIPIENT the card: onto their battlefield, into their
    // hand, into their graveyard (a graveyard deck's fuel), or — at worst —
    // exiled from a library they were not going to draw it from anyway. So the
    // sign is positive for the player whose library is dug, which is the whole
    // point of listing it: `?? "neutral"` would hide the Wild Growth shape
    // (`gre/ai/beneficence.ts`) where the bot points a gift at an opponent.
    // The `rest` leg's self-mill is a cost, but it is the SAME player's cost
    // and does not flip who benefits.
    revealUntilMatch: "beneficial",
    winGame: "beneficial",
    // ── Attacks on the recipient ──────────────────────────────────────────
    dealDamage: "harmful",
    dealDamageDividedAsChosen: "harmful",
    dealDamageToEach: "harmful",
    loseLife: "harmful",
    loseGame: "harmful",
    destroy: "harmful",
    // CR 701.14a — the stake is the `other` combatant; the fighter's sign is
    // split to neutral per slot (`SPLIT_SIGN_OPS` in `beneficence.ts`), which
    // runs before this row, since a fighter is right on either side's board.
    fight: "harmful",
    exile: "harmful",
    exileWithAttachments: "harmful",
    // CR 701.65a — the owner loses the permanent or the spell and the mana on
    // it, and keeps only a {2} recast.
    airbend: "harmful",
    // CR 702.26b — the recipient loses use of the permanent until its next
    // untap step: an attack on the one it is aimed at, however brief.
    phaseOut: "harmful",
    counter: "harmful",
    // CR 400.7 (issue #2605) — un-casting someone's spell is an attack on them
    // whatever zone it lands in, exactly like `counter`. Listed explicitly
    // rather than left to the `?? "neutral"` fallback: "return target spell to
    // its owner's HAND" reads superficially like a gift, and a neutral sign is
    // how the bot ends up handing an effect to the opponent.
    moveSpellFromStack: "harmful",
    // CR 115.7a — the retargeting player redirects someone else's spell at a
    // target of their own choosing: an attack on the spell's controller, not a
    // gift, so it must not be left to the `?? "neutral"` fallback.
    retarget: "harmful",
    // CR 112.2 — the spell is taken from its controller: an attack on them,
    // aimed at someone else's spell like a counter.
    gainControlOfSpell: "harmful",
    // CR 707.10 — the named player gains a copy of the spell, theirs to
    // retarget (CR 707.10c): a gift to them, like a free spell, never an
    // attack. The copy's own consequences are priced by the script's Ops.
    copyResolvingSpell: "beneficial",
    // CR 707.10 — the resolving controller gains a copy of a spell they
    // control, theirs to retarget (CR 707.10c): a gift, like a free spell.
    copySpell: "beneficial",
    discard: "harmful",
    // CR 106.4 — the recipient loses every unspent mana: strictly a loss.
    drainManaPool: "harmful",
    // CR 401.4 (issue #3006) — taking N cards out of `player`'s hand and
    // burying them under their next draws is an attack on `player`, and the
    // review of this census found the shipped card that proves it: Stunted
    // Growth is `targetRequirement: { type: "player" }` over a script that is
    // NOTHING but this Op. Its executor suspends on a `requestChoice`, so
    // `resolvedMarginDelta` probes zero for both target variants (the cards
    // have not moved yet) — the sign is the only term that can tell the two
    // apart, and without it the bot pointed a strictly harmful sorcery at
    // itself on rollout noise. Inert for Brainstorm's own second clause and
    // Jace's `0`, where `player` is `"controller"` and there is no announced
    // slot to stamp.
    putBack: "harmful",
    // CR 701.9 / 400.7 (issue #3006) — every shape of this Op that DOES
    // anything takes cards away from `player`: the `sweep` clause discards
    // every hand card they did not pick (Noxious Vapors), and
    // `onPicked: "returnToHand"` bounces the battlefield permanents they did
    // (Planar Overlay). Being picked only means SURVIVING the sweep, so there
    // is no branch in which the Op hands `player` anything. The one shape the
    // TYPE still admits that does nothing at all — `onPicked: "keep"` with
    // `sweep` omitted — ships on no card and costs nothing mis-signed: a wrong
    // sign on a no-op can only decline a variant that changes nothing.
    chooseCategorized: "harmful",
    discardAtRandom: "harmful",
    mill: "harmful",
    // CR 701.13 Exile (issue #3235) — harmful for the same reason its
    // graveyard-bound sibling below is: the Op takes cards off `player`'s
    // library for good. The impulse permission that usually follows is a
    // SEPARATE Op with its own sign, so this one is never the beneficial half
    // of that pair.
    exileTopOfLibrary: "harmful",
    // CR 613.1b layer 2 — a control change strips the permanent from the
    // player who currently controls it.
    gainControl: "harmful",
    preventRegeneration: "harmful",
    exileOnDeath: "harmful",
    // CR 614.1a — the permanent it names can no longer leave to any other zone,
    // the same denial as `exileOnDeath` on every departure path.
    exileOnLeave: "harmful",
    // CR 615.12 / 614.9 — the lock is armed on a creature the caster intends to
    // KILL through a shield/redirect the defender would otherwise get to use
    // (Whippoorwill). Harmful to the permanent it names, exactly like its
    // `preventRegeneration` / `exileOnDeath` sentence-mates.
    lockDamage: "harmful",
    // CR 615.12 (issue #3303) — a genuine neutral, and the reason is structural
    // rather than deferred: `suppressDamagePrevention` names no object at all.
    // It has no target, no player field and no recipient of any kind (the flag
    // lives on the GAME and is symmetric — it unprevents damage dealt to its
    // own caster as readily as damage dealt to the opponent), so there is no
    // stake for a sign to attach to and nothing a beneficence-driven redirect
    // could aim differently. Its magnitude lives in `OP_VALUERS` above, where
    // an effect with no recipient belongs.
    suppressDamagePrevention: "neutral",
    restrictActivation: "harmful",
    restrictLandPlay: "harmful",
    restrictLifeGain: "harmful",
    grantExtraLandDrops: "beneficial",
    // CR 400.11b — plays of a card the recipient owns from outside the game.
    grantOutsideGamePlays: "beneficial",
    restrictCasting: "harmful",
    markAssignsNoCombatDamage: "harmful",
    skipNextUntap: "harmful",
    returnToHandAtNextUntap: "harmful",
    skipNextTurn: "harmful",
    controlNextTurn: "harmful",
    skipDrawStepThisTurn: "harmful",
    unattach: "harmful",
    armGraveyardRedirect: "harmful",
    shuffleSelfIntoLibrary: "harmful",
    // CR 613.1f layer 6 — stripping every ability takes the permanent's whole
    // printed function away from whoever controls it. Always an attack, never
    // a gift: unlike a P/T set (which can go either way) there is no "loses
    // all abilities" that helps its recipient.
    loseAllAbilities: "harmful",
    // CR 709.5g — the permanent loses a door's rules text.
    lockHalf: "harmful",
    // CR 613.1f layer 6, SOURCE-KEYED sibling of `loseAllAbilities` above
    // (issue #1562) — same "always an attack" reasoning: a temporary ability
    // strip still takes the permanent's whole printed function away from
    // whoever controls it for as long as it lasts.
    loseAllAbilitiesWhileSourceRemains: "harmful",
    // ── Explicitly signless ──────────────────────────────────────────────
    // CR 608.2h / 400.7 (issue #2384) — the cross-ability binding memory names
    // no recipient at all: it writes and reads a last-known-information row on
    // the source itself, helping and hurting nobody. Listed rather than left to
    // the `?? "neutral"` fallback so the sign is a RECORDED decision — a silent
    // absence would read as "sign genuinely context-dependent", which these are
    // not. Whatever material follows belongs to the Ops that read the recalled
    // binding.
    captureBinding: "neutral",
    // CR 608.2h — the read half of the same last-known-information pair: it
    // replays a row written on the source and names no recipient either.
    recallCapturedBinding: "neutral",
    // CR 400.2 (issue #2383) — a private look moves no material and names no
    // beneficiary: the LOOKER gains information, while the Op's recipient (the
    // hand's owner) is neither helped nor hurt. Listed rather than left to the
    // `?? "neutral"` fallback so the sign is a RECORDED decision, matching the
    // pair above; the public `reveal` and `lookRandomHand` predate this
    // convention and stay unlisted at the same effective sign.
    lookHand: "neutral",
    // ─────────────────────────────────────────────────────────────────────
    // The rest of the signless census (issue #3006). Every implemented Op now
    // either carries a sign above, is one of the parametrized cases in
    // `opBeneficence`, is a `STRUCTURAL_CONSTRUCTS` member, or appears BELOW
    // with a one-line reason saying why it moves no stake its recipient could
    // be redirected over. `?? "neutral"` is still the runtime fallback, but it
    // is no longer reachable by an implemented Op — `opBeneficenceCensus.bot.test.ts`
    // reds on the first one that slips through. A row here is a DECISION on
    // the record; "deferred" and "tracked by #N" are not reasons.
    // ─────────────────────────────────────────────────────────────────────

    // ── Binds a value; the stake belongs to the sibling Op that reads it ──
    // CR 601.2b — the Op writes a binding and no material. `mayPay` binds a
    // boolean whose consequence is a sibling `if` reading it; `nameCard`'s
    // `bind` is REQUIRED for exactly this reason (a name nothing reads back is
    // meaningless). Neither is walked by `collectScriptSigns` for material, and
    // neither should be. Their sibling `choice` is NOT here: it binds too, but
    // some of its kinds bind a COERCED pick, which is a sign — see
    // `opBeneficence` below.
    mayPay: "neutral",
    // CR 122.1 (issue #14340) — the sign is the picked KIND's: a -1/-1 counter
    // gone is a gift to the permanent's controller, a +1/+1 or loyalty counter
    // gone a loss. The Op names no kind, so it has no sign of its own to give a
    // redirect reader (`counters` reads its `counter` field for exactly this).
    removeAnyCounter: "neutral",
    // CR 701.61a — `forage` is the forager's own cost, out of their own
    // graveyard or Food, and binds the boolean its sibling `if` reads: the
    // stake is that arm's, and the Op itself has no recipient a redirect could
    // move — it always acts on the player who chose to forage.
    forage: "neutral",
    // CR 107.3f (issue #1701) — same shape as `mayPay` above, one step further:
    // it binds a NUMBER, and its consequence is entirely the sibling Op that
    // reads the binding back (`bind` is required for exactly that reason). What
    // it does to the `player` it names is hand them an OPTION whose floor is
    // "pay nothing" — there is no stake a redirect could move, because the
    // recipient decides the magnitude themselves and 0 is always available.
    payVariableMana: "neutral",
    // CR 107.1c (issue #1421) — a bare nomination hands the `player` it names
    // a free choice over a number and takes nothing from them: there is no
    // resource spent, no object moved and no life or card at stake, so there
    // is nothing a redirect of the recipient could move. The CONSEQUENCE has a
    // recipient and a sign, but it belongs to the Op that reads the binding,
    // which carries its own row.
    chooseNumber: "neutral",
    // A life bidding (issue #15477) takes life only from a bidder who CHOSE
    // the high bid, and names no recipient a redirect could swap: both
    // bidders act for themselves. The stake it decides has its sign on the
    // Op the `if` arm runs (a `counter`), which carries its own row.
    bidLife: "neutral",
    // CR 705 (issue #3813) — flipping coins hands the flipper nothing and
    // takes nothing from them: no card, life, object or resource moves. The
    // counts it binds have a recipient and a sign only through the Op that
    // reads them, which carries its own row.
    coinFlipSeries: "neutral",
    // CR 701.20a — binds the chosen NAME; the material is whatever later Op
    // reads the binding back, which is why `bind` is a required field.
    nameCard: "neutral",
    // Issue #1702 — binds a RANDOM pick of cards and moves none:
    // the zone's owner is neither helped nor hurt until the sibling Op that
    // reads the picks acts on them (a `moveZone` to exile, to hand), which
    // carries its own row. `bind` is required for exactly that reason.
    selectAtRandom: "neutral",
    // CR 205.3m (issue #3721) — `nameCard`'s twin for creature types, and
    // neutral for the identical reason: the Op hands its `player` a pick out
    // of CR 205.3m's table and takes nothing from anyone. It moves no card, no
    // life and no permanent, so there is no stake a redirect of the recipient
    // could act on; the sign belongs entirely to the Ops that read the binding
    // back (Tsabo's Decree's `discard` and `destroy`), each of which carries
    // its own row and names its own recipient. `bind` is required for exactly
    // that reason.
    chooseCreatureType: "neutral",
    // neutral for the same reason: a pick out of CR 205.3i's land-type table
    // moves no material; the `setSubtype` that reads it back carries the sign.
    chooseLandType: "neutral",
    // CR 701.38 (issue #2071) — collecting votes hands each voter a choice
    // and takes nothing from anyone: no card, life, object or resource moves.
    // The winners have a recipient and a sign only through the Op that acts
    // on them (`exile`), which carries its own row.
    vote: "neutral",
    // CR 601.2b — divides `objects` into two piles under `chosenBind` /
    // `otherBind`. The pile members are DERIVED from the divider's split and
    // are never announced, so there is nothing here for a redirect to act on —
    // the module's SCOPE paragraph (`ai/beneficence.ts`), the same reason a
    // `forEach` body's recipients are out of this axis's scope. (Note what this
    // reason does NOT claim: `chosenEffect` / `otherEffect` are not in
    // `collectScriptSigns`' recursion switch, so their members' signs are not
    // computed anywhere. That costs nothing while the recipients are derived,
    // and would have to change before a pile body could ever name a slot.)
    divideIntoPiles: "neutral",

    // ── Information only: no card changes zone, no life changes ──────────
    // CR 701.20a — a PUBLIC reveal makes information common knowledge and
    // moves nothing. Sibling of the already-listed `lookHand` (CR 400.2, the
    // private read); listed now rather than left to the `?? "neutral"`
    // fallback so both halves of the look/reveal family are on the record.
    reveal: "neutral",
    // CR 400.2 — a PRIVATE random look. The LOOKER gains information; the
    // hand's owner (this Op's recipient) is neither helped nor hurt. Identical
    // reasoning to `lookHand` above, which it predates.
    lookRandomHand: "neutral",
    // CR 701.24 — `action: "shuffle"` randomizes an ORDER and moves no card
    // between zones. Its real value is informational (shuffling away a
    // stacked top is an attack, shuffling your own library after a tutor is a
    // cost you chose) and depends on knowledge — whether the top is stacked —
    // that a per-Op-name sign does not have. CR 701.20e `action: "look"` (issue
    // #11071) is the owner looking at their OWN top cards: actor and
    // recipient are one player and nothing moves, so there is no stake to
    // redirect — the same reasoning as `lookHand`.
    libraryLook: "neutral",

    // ── Self-directed by construction: actor and recipient are one player ──
    // CR 400.7 / 608.2m — redirects `$source` (the resolving object) to exile
    // instead of the graveyard. It names no recipient but the resolving side
    // and carries no announced slot, so there is no cross-player direction to
    // rank.
    exileSelf: "neutral",
    // CR 401.4 (issue #1046 family) — `player` pays `costPerKept` to keep
    // cards THEY drew this turn. Both the cost and the kept cards belong to
    // the same player, so the Op has no second side to be pointed at.
    rangedTopdeck: "neutral",
    // CR 701.21 — the two shapes are `permanents` (a `choice` Op's picks) and
    // `target` (`$source`, or a permanent snapshot-bound earlier in the same
    // script — Kjeldoran Elite Guard's own cost). NEITHER names an announced
    // slot: the picks arrive through a `{ ref }` and the target through a
    // snapshot, so there is no slot here for a sign to land on even if one were
    // written. The edict shape ("target player sacrifices a creature") is
    // ranked, but one Op earlier — the `choice` that names the announced player
    // and coerces their pick. Signing it here as well would double-count the
    // same coercion onto the same slot.
    sacrifice: "neutral",
    // CR 701.21a + CR 400.7 — a swap inside ONE player's own zones: the
    // sacrificed permanent and the returned card both belong to the same
    // player (the graveyard group is bound to the permanent's controller), so
    // the Op has no recipient a sign could be redirected over; whether it
    // helps is the comparison of the two cards, which the target-tuple scoring
    // reads, not a direction.
    sacrificeAndReturn: "neutral",
    // CR 701.42a — both permanents are the resolving controller's own by the
    // Op's own gate and the melded permanent comes back under that same player,
    // so no recipient exists a sign could be redirected over; whether it helps
    // is the comparison of the two boards, which the search reads.
    meld: "neutral",

    // ── Schedulers: the material is in a body announced at another time ────
    // CR 603.7b / 603.3d — both Ops put an Op LIST somewhere else in time, and
    // that body names its own recipients when it fires: a `reflexiveTrigger`
    // announces its own `targetRequirement` slot 0 as it goes on the stack,
    // which is a DIFFERENT object from the outer announcement's slot 0. Signing
    // the scheduler would attribute the body's sign to whatever fills the outer
    // slot of the same index — the wrong permanent, confidently.
    delayedTrigger: "neutral",
    // CR 603.3d — same reasoning, and sharper: this one announces its OWN slot
    // 0 as the reflexive ability goes on the stack, so the outer slot 0 it
    // would be signed against is a different object entirely.
    reflexiveTrigger: "neutral",

    // ── Genuinely two-directional: the sign is not a property of the name ──
    // CR 613.1d layer 4 — adding or replacing a subtype is set-up, and it sets
    // up either direction: your land becomes a Forest for a fetch, or an
    // opponent's dual becomes a plain Mountain and loses its abilities (Blood
    // Moon). `setSubtype` REPLACES, which makes the direction depend on what
    // was there to begin with.
    addSubtype: "neutral",
    // CR 613.1d layer 4 — REPLACES rather than adds, so the direction depends
    // on what was there to begin with (Blood Moon strips a dual's abilities;
    // the same Op turns your own land into an Island for an Islandwalker).
    //
    // Issue #3194 asked whether a subtype change aimed at the mover's own land
    // should stop reading as neutral, after the bot re-typed its own sole blue
    // source on turn 1. It should not, and the case is not evidence that it
    // should: this sign is per announced TARGET SLOT (`beneficence.ts`), and
    // the mode that did it declares no target at all — it reaches a permanent
    // through a resolution-time choice, which no per-Op sign can see. Signing
    // this row `harmful` would therefore not have moved that decision by one
    // visit, and would misread Blood Moon, the fetch enabler and the
    // Islandwalker setup, which are the same Op in the other direction. The
    // axis that case needed is reach-keyed, not name-keyed:
    // `reachesOnlyOwnSideThroughChoice` (`search.ts`).
    setSubtype: "neutral",
    // CR 613.1e layer 5 — a colour change only ever serves ANOTHER effect
    // (protection, a colour-matters filter), and the sign belongs to that
    // effect, not to the recolouring.
    setColor: "neutral",
    // CR 612.1 layer 3 — a text change re-aims the words of the target's own
    // abilities, and the same Op both arms (your protection now reads the
    // opponent's colour) and disarms (their Circle of Protection now names a
    // colour nobody plays): the direction is the chooser's word pick at
    // resolution, which no per-slot sign can see.
    addTextChange: "neutral",
    // CR 613.1d/613.1g layers 4 and 7b — animating a land arms it to attack
    // (a gift) and simultaneously exposes it to creature removal and summoning
    // sickness (an attack). Both are shipped, live plays.
    animate: "neutral",
    // CR 613.1g layer 7b — whether setting a base P/T is a buff or a shrink is
    // a function of the HOST's current P/T, which this axis does not read.
    // `pump` is signed precisely because its parameter IS the delta; this Op's
    // parameter is an absolute.
    setBasePT: "neutral",
    // CR 205.1a layer 4 — replacing a permanent's card types can strip
    // Artifact off an opponent's Equipment or turn your own land into a
    // creature. The composed effect's sign comes from the Ops it is paired
    // with — same treatment as `transform` below.
    setCardTypes: "neutral",
    // CR 205.1b layer 4 (issue #3725) — adding a card type helps or hurts the
    // recipient only through OTHER cards on the board (your artifact anthem
    // vs. the opponent's artifact removal), never through a field of the Op;
    // no stake is moved by the Op itself.
    addCardType: "neutral",
    // CR 707.2 — whether becoming a copy helps or hurts the recipient is a
    // function of the TWO bodies (your artifact copying your best creature is
    // a gift; an opponent's dragon copying a 1/1 is an attack), and neither
    // is a field of the Op — both are runtime permanents.
    becomeCopy: "neutral",
    // CR 701.27 — a transform can go either way: the werewolf faces are a buff in
    // one direction and a downgrade in the other, and the Op names neither.
    // (The exile-and-return flip-walker template `exileAndReturnTransformed`
    // above IS signed, because that one only ever upgrades.)
    transform: "neutral",
    // CR 701.20a — the routes are per-filter and can point in OPPOSITE
    // directions inside one Op (the hit to hand, the rest to the graveyard),
    // which is exactly the mixed-sign case `mergeSign` collapses to neutral
    // anyway. Unlike `revealUntilMatch` above — signed because every
    // destination it can name gets the recipient the card — no destination
    // here is fixed.
    revealTopAndRoute: "neutral",

    // ── The three the census was told to adjudicate (issue #3006) ─────────
    // CR 701.3a — the stake `attach` moves is what `$source` GRANTS its new
    // host, which is per-card: a flat sign here would read Pacifism and Wild
    // Growth identically. For an AURA CAST that payoff is read by the
    // attachment-payoff derivation (`auraAttachmentSign`, `ai/beneficence.ts`);
    // for this Op it is read by nothing, because `abilityTargetSlotBeneficence`
    // has no aura fallback and the one shipped announced-slot use is an
    // EQUIPMENT's activated ability. Its
    // mirror `unattach` is signed because removing an attachment has one
    // direction whatever it was. CR 301.5c / 702.151a also constrain every
    // shipped announced-slot use to a creature its controller controls, so
    // there is no cross-player slot to rank today; if one ever ships, the fix
    // is to teach `auraAttachmentSign` about equipment payoffs, not to guess a
    // sign here.
    attach: "neutral",
    // CR 400.7 — a flat sign is wrong in both directions (bouncing a
    // battlefield permanent is an attack on its controller; a targeted
    // graveyard-to-hand or graveyard-to-battlefield recovery is a gift to its
    // owner), and a `to`/`from`-parametrized one would still be wrong on the
    // legitimate save-my-own-creature bounce in response to removal. Note the
    // argument is about DIRECTION, not about the margin term covering it:
    // `destroy` and `exile` also move their material immediately and are signed
    // anyway, and a script whose earlier Op suspends leaves the margin probe at
    // zero regardless. What rules this Op out is that no single sign, and no
    // split on `to`/`from`, is right in every direction it ships in.
    moveZone: "neutral",
};

/** Keywords that are a DRAWBACK for the permanent that has them: granting one
 *  is an attack on its recipient, losing one is a gift. CR 702.26a — phasing
 *  takes the permanent out of the game every other turn of its controller;
 *  CR 702.3b — "A creature with defender can't attack." Read by
 *  `opBeneficence` (`loseAbility`) and by `auraAttachmentSign`
 *  (`beneficence.ts`, an Aura's `keyword-grant`). */
export const DRAWBACK_KEYWORDS: ReadonlySet<string> = new Set([
    "phasing",
    "defender",
]);

/** The Ops {@link opBeneficence} signs from their OWN fields rather than from
 *  {@link OP_BENEFICENCE}. Exported so the census guard
 *  (`opBeneficenceCensus.bot.test.ts`) can count them as signed WITHOUT
 *  re-listing them — a hand-copied list is the drift this census exists to
 *  stop. Keep in sync with the `switch` below; a name here that the switch does
 *  not handle would read `neutral` while claiming a sign. */
export const PARAMETRIZED_BENEFICENCE_OPS: ReadonlySet<string> = new Set([
    "pump",
    "counters",
    "distributeCountersAsChosen",
    "addPlayerCounter",
    "tapUntap",
    "scryReorder",
    "choice",
    "grantAbility",
    "loseAbility",
    "restrictCombat",
    "preventDamage",
]);

/** Issue #5161 (ADR 0151) — the `neutral` rows of the "Binds a value; the
 *  stake belongs to the sibling Op that reads it" group above: each writes a
 *  binding and moves no material, so its neutral sign is not an UNPRICED
 *  stake — the Op that reads the binding back carries its own row. The
 *  Complete Script test (`isCompleteScript`, `cardScriptValue.ts`) looks
 *  through them instead of letting them hold the Latent Floor up under every
 *  pay-or-lose script. Every member is `neutral` in {@link OP_BENEFICENCE}
 *  and the list itself is pinned (the census guard). `divideIntoPiles` sits
 *  in that group but is NOT here: its material is the `chosenEffect` /
 *  `otherEffect` bodies, which the valuer never walks — a pile split whose
 *  stake is unpriced, not merely moved to a sibling. */
export const BINDING_ONLY_OPS: ReadonlySet<EffectOp["op"]> = new Set<
    EffectOp["op"]
>([
    "mayPay",
    "payVariableMana",
    "chooseNumber",
    "coinFlipSeries",
    "nameCard",
    "chooseCreatureType",
    "chooseLandType",
    "selectAtRandom",
    "vote",
]);

/** Sign of one Op for its recipient (issue #1888). Reads the Op's own shape for
 *  the three Ops whose sign is a PARAMETER, not a name: a `pump` / `counters`
 *  can be a buff or a shrink, and `tapUntap` is a Twiddle in either direction.
 *  `neutral` for anything unlisted — the fail-open default (see the block
 *  comment above). */
export function opBeneficence(
    op: EffectOp,
    ctx: GroundingContext = contextFreeGrounding()
): Beneficence {
    switch (op.op) {
        case "pump": {
            // A +N/+N is a buff, a −N/−N is a shrink (Weakness). Read through
            // the SAME `signedValue` the `pump` valuer uses so a computed
            // amount resolves identically in both readers.
            const net =
                ctx.signedValue(op.power).amount +
                ctx.signedValue(op.toughness).amount;
            return net > 0 ? "beneficial" : net < 0 ? "harmful" : "neutral";
        }
        case "counters": {
            // CR 122 — a +1/+1 counter is a gift, a −1/−1 counter is not.
            // `remove` inverts whichever it is.
            const pt = parsePtCounter(op.counter);
            if (!pt) return "neutral";
            const sign = pt.power + pt.toughness;
            if (sign === 0) return "neutral";
            const net = op.action === "add" ? sign : -sign;
            return net > 0 ? "beneficial" : "harmful";
        }
        case "distributeCountersAsChosen": {
            // CR 122.1a — the same sign as a `counters` add of that kind: a
            // +1/+1 share is a gift to the creature's controller, a −1/−1
            // share an attack on them.
            const pt = parsePtCounter(op.counter);
            if (!pt) return "neutral";
            const sign = pt.power + pt.toughness;
            return sign > 0 ? "beneficial" : sign < 0 ? "harmful" : "neutral";
        }
        case "addPlayerCounter":
            // CR 122.1 — the SIGN is the counter KIND's, not the table's:
            // energy/experience are resources the recipient wants, poison is
            // an attack on them (CR 122.1f — ten loses the game). This case is
            // why `addPlayerCounter` has no `OP_BENEFICENCE` row: that table is
            // a flat Op→sign map and would have to pick one sign for both.
            return PLAYER_COUNTER_WEIGHT[op.counter].gift
                ? "beneficial"
                : "harmful";
        case "tapUntap":
            return op.action === "untap" ? "beneficial" : "harmful";
        case "grantAbility":
            // CR 508.1d (issue #1972) — every grant hands the recipient an
            // ability it wants (a keyword, an activated or triggered ability)
            // EXCEPT "attacks each combat if able", which takes a choice away:
            // the controller can no longer hold that creature back. Pointed at
            // an opponent's creature it is an attack on them (the forced
            // attack into blockers), so it signs harmful.
            return op.attackRequirement ? "harmful" : "beneficial";
        case "loseAbility":
            // CR 613.1f (issue #2125) — losing a keyword takes something the
            // recipient wants away (flying, first strike) EXCEPT a drawback
            // keyword, whose loss frees it: Elder Land Wurm losing defender
            // (CR 702.3b) can attack again.
            return DRAWBACK_KEYWORDS.has(op.ability) ? "beneficial" : "harmful";
        case "choice":
            // CR 601.2b (issue #3006, found in review) — most `choice` kinds
            // bind a FREE pick and carry no sign: the chooser picks what they
            // want, which is why this Op reads as a binder. Two kinds bind a
            // COERCED one. `sacrifice-permanents` and `discard-hand` make the
            // zone's owner give something up — that is the whole of Liliana of
            // the Veil's `−2` ("target player sacrifices a creature", whose
            // script is this Op plus a `sacrifice` reading its `{ ref }`) and
            // of the Mind Rot family. The stake belongs to the Op that names
            // the announced slot, and in the edict shape that is THIS one: the
            // `sacrifice`/`discard` that follows reads a `{ ref }` and names no
            // slot at all, so leaving both signless left the edict unranked and
            // the bot pointed Liliana at itself on rollout noise.
            //
            // CAVEAT for a future card: `announcedSlotsIn` stamps the sign on
            // EVERY `{ target: n }` the Op mentions, and `choice` can name two
            // players (`player` the chooser, `zoneOwner` the victim). Every
            // shipped card has at most one of them announced — Duress and
            // Thoughtseize choose with `player: "controller"` — so the stamp
            // lands on the victim today. A card announcing BOTH would need the
            // sign narrowed to the zone-owner slot first.
            return op.kind === "sacrifice-permanents" ||
                op.kind === "discard-hand"
                ? "harmful"
                : "neutral";
        case "scryReorder":
            // CR 701.22 vs CR 701.29 (issue #3006) — the SIGN is the `chooser`
            // field's, which is why this is a parametrized case and not a flat
            // row. With `chooser` unset the library's own owner decides what
            // stays on top: that is a scry, a gift to `player`. With `chooser`
            // set it is fateseal — someone else reads `player`'s next draw and
            // decides for them, an attack on `player` (the field's own doc:
            // "the player who MAKES the decision, when it is NOT the library's
            // owner"). Jace, the Mind Sculptor's `+2` is the live announced
            // slot: `player: { target: 0 }` over `{ type: "player" }` targets
            // BOTH seats (CR 115.1), the reorder moves no material, so
            // `resolvedMarginDelta` is blind and the pick fell to rollout
            // noise — the Wild Growth shape, on the ability half of the
            // announcement surface.
            //
            // Two things this deliberately does NOT do. It does not compare the
            // chooser to the slot's occupant — `opBeneficence` signs an Op for
            // whoever receives it and never reads the board (the same rule the
            // `addPlayerCounter` case is tested against), so pointing Jace's
            // `+2` at YOURSELF, which degenerates to a plain CR 701.22 scry,
            // reads `harmful` and is ranked below fatesealing the opponent.
            // That closes off a legitimate — if rarely correct — line, and it
            // is the price of a board-free sign. And, as with `choice` above,
            // `announcedSlotsIn` stamps every `{ target: n }` in the Op: a
            // card announcing its `chooser` gets the sign on the CHOOSER's
            // slot, backwards. Tahngarth's Glare is the one that does, and it
            // fateseals that same slot in its other Op, under a requirement
            // that admits only an opponent — the stamp moves no choice there.
            return op.chooser ? "harmful" : "beneficial";
        case "restrictCombat":
            // CR 508.1c (issue #2002) — "cant-attack-all" has no target and is
            // SYMMETRIC (every creature, both players'), the same shape
            // `suppressDamagePrevention` documents above: no stake for a sign
            // to attach to. "cant-block-all" (CR 509.1b — Chaos) is its
            // blocking twin: as targetless and as symmetric, so the same
            // "neutral".
            //
            // "cant-be-blocked" (CR 509.1b) restricts the DEFENDING player's
            // blocks, not the creature that receives it: it is evasion, a gift
            // to that creature — the same reading the valuer above prices it
            // at (`evasion` points). Signed "harmful", target ranking steered
            // the grant onto an opponent's creature and the valuer still paid
            // for it.
            //
            // The per-object restrictions on the creature itself
            // ("cant-attack", "cant-block", "must-block") are an attack on it:
            // "harmful".
            if (
                op.restriction === "cant-attack-all" ||
                op.restriction === "cant-block-all"
            )
                return "neutral";
            return op.restriction === "cant-be-blocked"
                ? "beneficial"
                : "harmful";
        case "preventDamage":
            // CR 615.1a (issue #5815) — the object a shield names is the
            // RECIPIENT it protects in every mode but one: `"all-from-source"`
            // names the SOURCE whose damage is erased ("prevent all combat
            // damage target attacking creature would deal" — Restrain,
            // Warning, Falling Timber). Erasing what a creature deals is an
            // attack on its controller, so pointing that slot at the bot's
            // OWN attacker is the misdirected cast. Every other mode keeps
            // the flat "beneficial" sign this Op carried in `OP_BENEFICENCE`
            // before this case existed.
            return op.mode === "all-from-source" ? "harmful" : "beneficial";
        default:
            return OP_BENEFICENCE[op.op] ?? "neutral";
    }
}

/** Walk an Effect Script, summing each Op's value (PRD #1423). The scalar sum
 *  feeds `cardValue`; the merged tag set feeds the context target-priors. */
export function valueEffectScript(
    effects: readonly EffectOp[],
    ctx: GroundingContext = contextFreeGrounding(),
    scope: ScriptScope = EMPTY_SCRIPT_SCOPE
): OpValue {
    let acc = ZERO_OP_VALUE;
    // Issue #3292 — the walk is SEQUENTIAL, so it can carry what the Ops before
    // it bound. `withBindingsOf` runs before each Op is valued, which is the
    // order the interpreter itself resolves in: a `choice` records its picks,
    // then the Ops after it read the binding back.
    let walkScope = scope;
    const blinked = blinkReturnedBindings(effects);
    const ownBlinked = ownBlinkedPicks(effects);
    for (let i = 0; i < effects.length; i++) {
        const op = effects[i];
        // CR 603.7a — the controller's own picks exiled and returned at the
        // next phase boundary: the board both halves move is the one the
        // evaluation already scores as standing. Read as a removal plus a
        // reanimation, it made the card worth more in hand than cast.
        if (isOwnBlinkHalf(op, ownBlinked)) continue;
        walkScope = withBindingsOf(walkScope, op, ctx);
        walkScope = withTemporaryExiles(walkScope, op, ctx, blinked);
        walkScope = withLandPick(walkScope, op);
        const value = valueOp(op, ctx, walkScope);
        const weight = contingentBindingWeight(op, walkScope);
        acc = addValues(
            acc,
            weight === 1
                ? value
                : { points: value.points * weight, tags: value.tags }
        );
    }
    return acc;
}
