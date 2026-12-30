// Shared "worth of a card" reads for the choice-node seam (PRD #1423, issue
// #1425). Both the per-kind candidate generator's structural hints
// (`choiceCandidates.ts`) and the DSL `priorFor` provider (`choicePriors.ts`,
// issue #1433) score a card through the SAME functions here, so a
// candidate's `hint` (what the prior seam is told) and the prior itself never
// drift apart — one source, read by both.
//
// A creature — on the battlefield OR still prospective in hand/library — is
// scored by `permanentWorth`: live EFFECTIVE P/T (CR 613, the layer system),
// genuinely context-aware by construction. A noncreature is scored through
// OP_VALUERS' per-Op value model (PRD #1423, issue #1426): a card WITH a real
// `effects[]`/`aiEffects` script is valued by what it actually DOES (a burn
// spell outranks a cantrip outranks a do-nothing enchantment) — issue #1433's
// fix for the bug class "every noncreature priced flat at 30" (a tutor used
// to rank a 3/3 body above a real removal/ramp spell). A card with NEITHER a
// real nor a shadow script floors at the v1 flat prior — the documented
// fallback for "no Op maps" (issue #1433's acceptance criterion), covering
// pre-DSL `resolve()` / `effect`-shorthand cards the migration hasn't reached
// (e.g. Black Lotus's mana ability, an `effect:` shorthand).

import type { CardInstanceState, GameState, PlayerState } from "../state";
import { floatingManaByColor, getOpponentId, getPlayer } from "../state";
import { opponentsAttackedThisCombat } from "../combat";
import { findPermanent } from "../lookup";
import { typeLineMatcher } from "../activationPrecondition";
import { getEffectivePT } from "../layers";
import { getInstanceManaCost, tryGetDefinition } from "../../cards";
import {
    getProducibleColorsOnBoard,
    hasManaAbility,
    isCreature,
    isLand,
} from "../constants";
import { sourceQuality } from "./sourceQuality";
import {
    DEFAULT_EVAL_WEIGHTS,
    FIT_BASE_EVAL_WEIGHTS,
    type LatentWeights,
} from "./evalWeights";
import { coversCostColors, manaUnitsFor } from "../manaAvailability";
import {
    carriesSpellOrAbilityScript,
    dslLatentAbilityScriptOpValue,
    dslSpellScriptOpValue,
    dslStandingAbilityScriptValue,
} from "./cardScriptValue";
import {
    contextAwareGrounding,
    isDamagedPlayerRef,
    type GroundingContext,
} from "./grounding";
import {
    hasGraveyardRecursionAccess,
    isSelfReachableInGraveyard,
    latentGraveyardValue,
} from "./graveyardReach";
import type { SearchFindDestination } from "./searchDestination";
import { FEATURE_BASIS } from "./featureBasis";
import type { OpValue, ValueTag } from "./featureBasis";
import { seatTokenYield } from "./tokenYield";
import { seatCounterYield } from "./counterYield";
import type {
    Color,
    EffectCardFilter,
    EffectCountSpec,
    EffectDifferenceOperand,
    EffectDifferenceTallyOperand,
    EffectForEachSelector,
    EffectPlayerRef,
    EffectScaledOperand,
    EffectTotalPowerValue,
    EffectValue,
} from "../../cards/types";

/** Rough board worth of a permanent — used to order sacrifice/discard
 *  victims AND search-library leads. Deliberately local/cheap (P/T based)
 *  rather than the full `evaluate.ts` currency: `gre/ai` must not depend on
 *  `evaluate.ts` (which already depends on this module's siblings). */
export function permanentWorth(
    state: GameState,
    card: CardInstanceState
): number {
    const pt = getEffectivePT(state, card);
    const p = Math.max(0, pt.power);
    const t = Math.max(0, pt.toughness);
    return card.types.includes("Creature") ? p * p + t * t + 10 : 20;
}

/** No-script flat floor — the v1 heuristic's flat noncreature prior (issue
 *  #1425), preserved as the honest fallback for a card the DSL layer has NO
 *  opinion on (issue #1433: "heuristics may remain as fallback where no Op
 *  maps"). Issue #1513: this floor must NEVER be applied to a card that DOES
 *  carry a real/shadow script — doing so flattened every sub-90-Forge-point
 *  script (a cantrip, a scry spell) to the same worth as a do-nothing card,
 *  silently reintroducing the "every noncreature priced flat" bug class
 *  #1433 was built to remove. A scripted card is ordered by its OWN value,
 *  full stop — see `noncreatureCardWorth` below. */
const NONCREATURE_FLOOR = 30;

/** The no-script floor in the SAME currency the scripts beside it are priced
 *  in. `NONCREATURE_FLOOR` is stated at the fit's prior vector
 *  (`FIT_BASE_EVAL_WEIGHTS.latent`), while a fully-read card is priced by the
 *  fitted one (`weights`). Left fixed, a refit that cheapens one dimension
 *  slides every script on it under a floor that did not move, and a card the
 *  reader knows nothing about (or has read one delayed clause of) outranks a
 *  card it has read whole — which, through `choiceCandidates.ts`'s top-K
 *  admission, can drop the real script from a search answer set.
 *
 *  So the floor moves by the vector's STEEPEST repricing: the smallest
 *  fitted/prior ratio over the basis. A script of non-negative per-dimension
 *  points scales by a weighted mean of those same ratios, never below their
 *  minimum, so any such script that clears the floor at the prior clears it
 *  under every fitted vector. The Weight Fit's trust region
 *  (`FIT_TRUST_REGION`) bounds every ratio, so the floor never drops below
 *  half its prior. */
export function noScriptFloor(
    weights: LatentWeights = DEFAULT_EVAL_WEIGHTS.latent
): number {
    const prior = FIT_BASE_EVAL_WEIGHTS.latent;
    let ratio = Infinity;
    for (let i = 0; i < FEATURE_BASIS.length; i++) {
        const feature = FEATURE_BASIS[i];
        ratio = Math.min(ratio, weights[feature] / prior[feature]);
    }
    return NONCREATURE_FLOOR * ratio;
}

/** Rescales OP_VALUERS' Forge-scale points (`opValuers.ts`'s currency — a
 *  representative burn spell ≈ 66-110, `DESTROY_VALUE` = 160) onto this
 *  module's smaller "board-worth" currency (`permanentWorth`'s scale — a 2/2
 *  ≈ 18, a 6/4 ≈ 62), so a mixed creature/noncreature candidate pool ranks on
 *  ONE consistent scale rather than two incompatible ones (issue #1433). */
const NONCREATURE_SCRIPT_SCALE = 1 / 3;

/** Merges two `OpValue`s: points summed, tags unioned (dedup) — the local
 *  sibling of `cardScriptValue.ts`'s private helper of the same shape,
 *  needed here to combine a NONCREATURE's spell script with its ability
 *  scripts (two different sites `cardScriptValue.ts` never itself merges). */
function mergeOpValue(a: OpValue, b: OpValue): OpValue {
    const tags = new Set<ValueTag>(a.tags.concat(b.tags));
    return { points: a.points + b.points, tags: [...tags] };
}

/** The registry-derived Op-valued script (`{ points, tags }`) of a card
 *  instance's DEFINITION, under a given grounding context — `undefined` for
 *  an unregistered id or a card with no script ANYWHERE on it. Merges the
 *  card's SPELL script (`dslSpellScriptOpValue`) with its (latent-discounted)
 *  ABILITY scripts (`dslLatentAbilityScriptOpValue`) — issue #1433 review
 *  finding 1: an ability-only noncreature (Nevinyrral's Disk, Icy
 *  Manipulator, Royal Assassin) carries no `effects[]` of its own, only an
 *  activated/triggered ability's, so reading the spell site alone silently
 *  floors it at the v1 flat prior and hides its `boardRemoval`/`targeted`
 *  tags from a context-aware reader (`contextAwareRemovalBonus`,
 *  `choicePriors.ts`). Reads the definition off the card's registry id,
 *  never the (wire-strippable) fat `card.card` blob. Exposed so a
 *  context-aware caller (the `priorFor` seam) can read the TAGS without
 *  re-deriving them. */
export function scriptOpValueOf(
    card: CardInstanceState,
    ctx?: GroundingContext
): OpValue | undefined {
    const defId = (card.card as { id?: string }).id;
    if (!defId) return undefined;
    const def = tryGetDefinition(defId);
    if (!def) return undefined;
    const spell = dslSpellScriptOpValue(def, ctx);
    const ability = dslLatentAbilityScriptOpValue(def, ctx);
    if (!spell) return ability;
    if (!ability) return spell;
    return mergeOpValue(spell, ability);
}

/** Latent worth of a NONCREATURE hand/library card (issue #1433's fix for the
 *  "every noncreature priced flat at 30" bug class): the OP_VALUERS
 *  spell-script PLUS ability-script value (context-free by default — the
 *  card's worth before it's cast; a context-aware caller passes its own
 *  `GroundingContext`) when the card has a real/shadow script anywhere on
 *  it, rescaled onto this module's currency. Issue #1513: the floor is the
 *  NO-SCRIPT fallback ONLY — a scripted card is never clamped up to it, so a
 *  66-Forge-point burn spell, a 45-point cantrip and a 10-point scry-only
 *  spell stay strictly ordered by their OWN value instead of all collapsing
 *  to the same worth as an unscripted card the moment their rescaled value
 *  dips below the floor (every real script here was previously
 *  indistinguishable from a do-nothing card below the 90-Forge-point line —
 *  `NONCREATURE_FLOOR / NONCREATURE_SCRIPT_SCALE`).
 *
 *  Issue #3383 adds the one case where the floor and a script COEXIST: a card
 *  whose only readable script is a delayed-trigger TEMPLATE
 *  (`carriesSpellOrAbilityScript` false — Mishra's Bauble, whose activated
 *  ability is a `resolve()` the reader cannot walk). #1513's rule is about a
 *  card the reader has READ WHOLE: there the script IS the card's worth, so
 *  clamping it up would flatten the ordering. Here the reader has read one
 *  delayed clause of a card it otherwise cannot see at all, so the floor still
 *  stands — it is the coverage fallback for the unread rest, and a partial
 *  reading must not push the card BELOW a card nothing is known about.
 *  Mishra's Bauble without this branch priced at 6.4 against a blank
 *  artifact's 30, which made the whole issue's fix backwards.
 *
 *  A CLAMP, not a sum (PR review): adding the two would rank a card the reader
 *  has read one clause of ABOVE cards it has read entirely — Mishra's Bauble
 *  at 36.4 over Counterspell's 31.1 — and this ranking is also
 *  `choiceCandidates.ts`'s top-K ADMISSION gate, so a fully-read card could be
 *  dropped from a search-library answer set by a partially-read one. The
 *  template's real lift over a blank card lands in the LEAF valuation instead
 *  (`cardValue.ts`, `dslDelayedTemplateValue`), which is scored against the
 *  whole board rather than used to truncate a candidate list. */
export function noncreatureCardWorth(
    card: CardInstanceState,
    ctx?: GroundingContext
): number {
    const floor = noScriptFloor(ctx?.latent.weights);
    const scripted = scriptOpValueOf(card, ctx);
    if (!scripted) return floor;
    const worth = scripted.points * NONCREATURE_SCRIPT_SCALE;
    const def = tryGetDefinition((card.card as { id?: string }).id ?? "");
    const templateOnly = !!def && !carriesSpellOrAbilityScript(def);
    return templateOnly ? Math.max(floor, worth) : worth;
}

/** Latent worth of a prospective card (hand/library — not yet in play):
 *  creatures reuse `permanentWorth` (off the battlefield, `getEffectivePower`
 *  degrades to the definition's base stats); noncreatures reuse
 *  `noncreatureCardWorth`. `ctx` (issue #1433 review finding 2), when passed,
 *  threads a CONTEXT-AWARE grounding through to the noncreature's script
 *  read — ignored for a creature (`permanentWorth` is already genuinely
 *  context-aware by construction, live effective P/T). */
export function prospectiveCardWorth(
    state: GameState,
    card: CardInstanceState,
    ctx?: GroundingContext
): number {
    // Issue #4932 — a land held in hand is the holder's next land drop, priced
    // by the holder's land count; CR 400.3: a card in hand is its owner's. The
    // gate is the ZONE: this function also prices battlefield, graveyard and
    // library pools (sacrifice / pick choices), where the curve is wrong.
    if (card.types.includes("Land") && !card.types.includes("Creature")) {
        const owner = getPlayer(state, card.ownerId);
        if (owner.hand.some((c) => c.id === card.id))
            return landInHandWorth(
                owner.battlefield.filter((c) => c.types.includes("Land"))
                    .length,
                noncreatureCardWorth(card, ctx)
            );
    }
    return card.types.includes("Creature")
        ? permanentWorth(state, card)
        : noncreatureCardWorth(card, ctx);
}

// --- Battlefield sacrifice pricing (CR 701.21a) -----------------------------

/** Board worth of a permanent that is ALREADY on the battlefield, the
 *  currency a forced sacrifice ranks its victims in. A creature is
 *  `permanentWorth` (live effective P/T). A noncreature is the no-script floor
 *  plus its STANDING ability scripts (`dslStandingAbilityScriptValue`:
 *  activated + triggered, minus mana abilities and minus ETB Abilities) — an
 *  ETB Ability is spent the moment its permanent enters (CR 603.6a), so a dual
 *  whose surveil already happened is worth what it still does, never what it
 *  did. The zone-blind `prospectiveCardWorth` reads the spell and ETB scripts
 *  a permanent in play no longer owns, which is how a surveil land priced
 *  below a basic. Signed: a standing drawback (an upkeep tax) reads below the
 *  floor, so it goes first. */
export function battlefieldPermanentWorth(
    state: GameState,
    card: CardInstanceState
): number {
    if (isCreature(card)) return permanentWorth(state, card);
    const def = tryGetDefinition((card.card as { id?: string }).id ?? "");
    const standing = def ? (dslStandingAbilityScriptValue(def) ?? 0) : 0;
    return NONCREATURE_FLOOR + standing * NONCREATURE_SCRIPT_SCALE;
}

/** A mana rock: a noncreature, nonland permanent with a mana ability
 *  (CR 605.1a) — Sol Ring, a Talisman. */
function isManaRock(card: CardInstanceState): boolean {
    return !isCreature(card) && !isLand(card) && hasManaAbility(card);
}

/** CR 205.4c — a land with the supertype "basic", read off the definition
 *  (an instance carries no supertypes). */
function isBasicLand(card: CardInstanceState): boolean {
    if (!isLand(card)) return false;
    const def = tryGetDefinition((card.card as { id?: string }).id ?? "");
    return def?.supertypes?.includes("Basic") ?? false;
}

/** Whether `first` must be sacrificed before `then` may be — the orders a
 *  forced sacrifice keeps whatever the board:
 *
 *  - a mana rock goes before any creature (the owner's ruling, issue #8382);
 *  - a basic land (CR 205.4c) before any nonbasic land (the same ruling);
 *  - a mana rock before any nonbasic land — an EXTENSION of the ruling, not
 *    part of it: the evaluation prices a rock's card worth far above a dual's
 *    (Talisman of Curiosity 44.6 against Hedge Maze 16.6 realised), so with
 *    the first two orders alone the search kept a rock and gave the dual,
 *    which the ruling's own outcome forbids. A rock against a basic is NOT
 *    ordered — Sol Ring before a lone Island is no ruling anyone made.
 *
 *  Every other pair (lands against creatures, other noncreatures against
 *  anything) is left to the worth and to the search. */
export function sacrificeGoesFirst(
    first: CardInstanceState,
    then: CardInstanceState
): boolean {
    const nonbasicLand = isLand(then) && !isBasicLand(then);
    if (isManaRock(first) && (isCreature(then) || nonbasicLand)) return true;
    return isBasicLand(first) && nonbasicLand;
}

/** Each pool member's sacrifice RANK: its {@link battlefieldPermanentWorth},
 *  lowered where needed so that sorting by rank is a linear extension of
 *  {@link sacrificeGoesFirst} — every basic ranks below the pool's cheapest
 *  nonbasic land, then every mana rock below its cheapest creature or
 *  nonbasic land.
 *  The one ranking both the search's answer set (`choiceCandidates.ts`) and
 *  the Brain's worst-first fallback (`bot-view.ts`) read, so the two cannot
 *  disagree on an order. */
export function sacrificeRankWorths(
    state: GameState,
    pool: readonly CardInstanceState[]
): Map<string, number> {
    const worth = new Map(
        pool.map((c) => [c.id, battlefieldPermanentWorth(state, c)])
    );
    const cheapest = (pred: (c: CardInstanceState) => boolean) =>
        Math.min(...pool.filter(pred).map((c) => worth.get(c.id) ?? Infinity));
    const lowerBelow = (
        pred: (c: CardInstanceState) => boolean,
        floor: number
    ) => {
        for (let i = 0; i < pool.length; i++) {
            const c = pool[i];
            if (pred(c) && worth.get(c.id)! >= floor)
                worth.set(c.id, floor - 1);
        }
    };
    lowerBelow(
        isBasicLand,
        cheapest((c) => isLand(c) && !isBasicLand(c))
    );
    lowerBelow(
        isManaRock,
        cheapest((c) => isCreature(c) || (isLand(c) && !isBasicLand(c)))
    );
    return worth;
}

// --- Library-search target pricing (CR 701.23) ------------------------------

/** Lands in play at which searching up ANOTHER land stops being development
 *  and starts being flood (a rough Forge-style curve point). Below it a
 *  fetched land outranks a small creature; at or above it, it is nearly
 *  worthless. */
const LAND_SEARCH_SATURATION = 5;

/** Worth of a fetched LAND at zero lands in play, decaying `LAND_SEARCH_STEP`
 *  per land already on the battlefield until `LAND_SEARCH_SATURATION`. */
const LAND_SEARCH_BASE = 70;
const LAND_SEARCH_STEP = 10;
const LAND_SEARCH_FLOODED = 20;

/** Worth of the best card in the searcher's hand that a fetched land must be
 *  the decisive colour source for, before the land is priced as filling that
 *  need — a trivial card does not make a land decisive. */
const LAND_NEED_MIN_SPELL_WORTH = 25;

/** Bonus for a land supplying a coloured requirement the board cannot produce
 *  for a valuable card in hand. Strictly above any {@link sourceQuality} a
 *  land can carry (a five-colour dual-purpose source is 108 once scaled), so need dominates quality. */
const LAND_NEED_BONUS = 120;

/** Rescales {@link sourceQuality} (auto-tap's tie-break currency, deliberately
 *  tiny) onto the fetch curve's scale, so a better source separates from a
 *  basic by more than rollout noise. */
const LAND_QUALITY_SCALE = 3;

/** Colours a cost can demand and a land can supply (colourless excluded). */
const NEEDABLE_COLORS: readonly Color[] = ["W", "U", "B", "R", "G", "C"];

/** Worth of a land HELD in hand at zero lands in play (issue #4932): the same
 *  land-count shape as the fetch curve, but landing on the land's own flat
 *  worth (`flat`, what it priced at before the curve) at
 *  `LAND_SEARCH_SATURATION`, so a flooded holder's land is priced exactly as
 *  before. Linear in between. A land in hand is the holder's next land drop,
 *  so a landless player must not shed it for a spell it cannot yet cast. */
const LAND_HAND_BASE = 70;

/** Latent worth of a land in a `holderLands`-land holder's hand — a pure
 *  function of the holder's land count and the land's flat worth. */
export function landInHandWorth(holderLands: number, flat: number): number {
    if (holderLands >= LAND_SEARCH_SATURATION || flat >= LAND_HAND_BASE)
        return flat;
    return (
        flat +
        ((LAND_HAND_BASE - flat) * (LAND_SEARCH_SATURATION - holderLands)) /
            LAND_SEARCH_SATURATION
    );
}

// --- Graveyard-bound finds (issue #3041) -----------------------------------
//
// A find is worth what it is worth IN THE ZONE THE EFFECT PUTS IT, and for
// every destination but one that is the same question this module already
// answered: a card going to hand or the battlefield is about to be cast or is
// about to be a permanent, so its prospective/fetch-curve worth IS its worth.
// A card going to a GRAVEYARD is a different question entirely, and pricing it
// with the hand answer is what made Entomb fetch a dual land: the land's
// fetch-curve worth (~70 at a low land count) beat every reanimation target's
// prospective worth, and the generator's top-K admission — which ranks by this
// same function — could drop the reanimation target out of the answer set
// altogether, so no amount of reward could correct it.
//
// The worth of a card in a graveyard is `graveyardReach.ts`'s question, already
// answered there for the leaf evaluator's `graveyardReach` term (issue #3042)
// and reused verbatim here rather than re-derived: a graveyard is a DEAD ZONE
// by default, and a card in it earns credit only to the extent its owner can
// actually reach it — recursion they hold or control, or the card being usable
// out of the graveyard on its own. No card names, no archetype classifier
// (ADR 0102).

/** Rescales `latentGraveyardValue`'s Forge-scale points (`cardValueById`'s
 *  currency — the same scale `OP_VALUERS` uses) onto this module's smaller
 *  board-worth currency, exactly as {@link NONCREATURE_SCRIPT_SCALE} does for a
 *  noncreature's script value, so a graveyard-bound candidate pool ranks on the
 *  SAME scale as every other candidate pool. */
const GRAVEYARD_FIND_SCALE = NONCREATURE_SCRIPT_SCALE;

/** How much of a reachable card's latent worth survives the trip through a
 *  graveyard. Strictly less than 1: getting it back costs the recursion card
 *  and the mana to run it, neither of which this pricing models.
 *
 *  Together with its unreachable twin below, this pair is the ORDERING
 *  mechanism, not a uniform scale factor: `isSelfReachableInGraveyard` is a
 *  PER-CARD predicate, so two finds in one node can sit on different sides of
 *  the 0.6-vs-0.05 split. That is exactly what makes a self-reachable card
 *  outrank a much larger one that nothing can return. */
const GRAVEYARD_REACHABLE_FRACTION = 0.6;

/** …and how little survives when nothing can reach the card in a graveyard.
 *  Near-floor rather than exactly zero on purpose: at zero every unreachable
 *  find ties, and the generator's top-K admission would then keep whichever
 *  identities sort first alphabetically. Burying into a graveyard nobody can
 *  spend genuinely is low-value — the ranking should say so — but it should
 *  still say WHICH low-value card it would bury, so the ordering among them
 *  stays their own. */
const GRAVEYARD_UNREACHABLE_FRACTION = 0.05;

/** Worth of a find that the source effect puts into a graveyard.
 *
 *  WHOSE graveyard is CR 400.7's question, not the searcher's: a card put into
 *  a graveyard goes to its OWNER's. So reachability is read against
 *  `card.ownerId`, which for every shipped search is the searcher anyway
 *  (all 51 are `player: "controller"`) but is the correct player by rule rather
 *  than by coincidence — reading the searcher would, on a "search target
 *  opponent's library and bury it" card, scan the BOT's hand for recursion that
 *  would serve the opponent. What that card would additionally need is a
 *  SIGN flip (a reachable card in the opponent's graveyard is bad for the bot),
 *  and no such card exists to calibrate one against; the four cross-player
 *  searches in the catalogue all move to exile, never a graveyard.
 *
 *  Both reach shapes come from `graveyardReach.ts`, the single authority:
 *  `hasGraveyardRecursionAccess` (the player holds/controls something that pulls
 *  a card back out) and `isSelfReachableInGraveyard` (the card is castable or
 *  activatable from there on its own). The latter's precondition is normally
 *  "the card is in `player.graveyard`" — here it is asked HYPOTHETICALLY, of a
 *  card still in the library, which is exactly the question the pricing needs
 *  ("if I bury this, can I use it?") and which the predicate answers off the
 *  same printed-mechanism + battlefield-permission reads either way.
 *
 *  `recursionAccess`, when supplied, is the caller's already-computed
 *  `hasGraveyardRecursionAccess` for this node. That predicate is PLAYER-level
 *  and node-invariant while the per-card `isSelfReachableInGraveyard` is not, so
 *  recomputing it per pool card made a graveyard-bound node 3.6x the cost of a
 *  hand-bound one (measured on a 56-card library in review of PR #3077:
 *  0.575 ms vs 0.160 ms per `choiceCandidates` call). Omitted, it is computed
 *  here — the answer is identical either way.
 *
 *  A land needs no carve-out and gets none: its latent worth is
 *  `NONCREATURE_BASE` (8 Forge points — `creatureBody.ts`), so it prices at the
 *  floor by VALUE, while a fat reanimation target prices far above it. That is
 *  the fix — the land fetch curve simply never applies to a zone where a land
 *  produces no mana. */
function graveyardFindWorth(
    state: GameState,
    card: CardInstanceState,
    recursionAccess?: { playerId: string; hasAccess: boolean }
): number {
    // CR 400.7 — the card lands in its OWNER's graveyard.
    const owner = getPlayer(state, card.ownerId);
    const recursion =
        recursionAccess && recursionAccess.playerId === owner.id
            ? recursionAccess.hasAccess
            : hasGraveyardRecursionAccess(owner);
    const reachable =
        recursion || isSelfReachableInGraveyard(state, owner, card);
    const fraction = reachable
        ? GRAVEYARD_REACHABLE_FRACTION
        : GRAVEYARD_UNREACHABLE_FRACTION;
    return latentGraveyardValue(card) * GRAVEYARD_FIND_SCALE * fraction;
}

/** The player-level half of {@link graveyardFindWorth}'s reachability gate,
 *  hoisted so a caller pricing a whole pool pays it ONCE (see that function's
 *  `recursionAccess` note). Exported rather than inlined at each call site so
 *  the hoisted read and the fallback inside the pricing can never be two
 *  different predicates. Cheap no-op for a non-graveyard destination — the
 *  caller skips it, and the pricing never asks. */
export function graveyardRecursionAccessFor(
    state: GameState,
    playerId: string
): { playerId: string; hasAccess: boolean } {
    return {
        playerId,
        hasAccess: hasGraveyardRecursionAccess(getPlayer(state, playerId)),
    };
}

/** What the caller has already worked out about THIS search node, shared by
 *  both consumers so they can never price the same node differently. Both
 *  fields are node-invariant — one derivation per node, not one per pool card
 *  (see {@link graveyardFindWorth}'s `recursionAccess` note for the measured
 *  reason the second field exists). An absent `pricing`, or an absent
 *  `destination` inside it, is the documented "cannot derive" fallback and
 *  prices exactly as this function did before issue #3041. */
export type SearchPricing = {
    /** Zone the source effect moves the find to (`searchFindDestination`). */
    destination?: SearchFindDestination;
    /** A `hasGraveyardRecursionAccess` answer the caller already computed,
     *  CARRYING THE PLAYER IT IS ABOUT. The player is not decoration: the
     *  hoisted value is the LIBRARY's owner while the reach question is about
     *  the found card's OWNER (CR 400.7), and those two coincide for every
     *  shipped search but are not the same thing. Pricing uses the hint only
     *  when the ids match and recomputes otherwise, so the optimisation can
     *  never change an answer. */
    recursionAccess?: { playerId: string; hasAccess: boolean };
    /** The caller is the searcher choosing from its own library
     *  (`search-library`), so its hand may be read for coloured need. Absent
     *  for look-at-top / fateseal callers, whose "searcher" can be the
     *  opponent, whose hand is never read (CR 402.3). */
    handNeed?: boolean;
};

/** Rough latent worth of a card a library search could find (CR 701.23), used
 *  to RANK targets and to feed the `priorFor` seam — never legality. Priced
 *  against the zone the source effect actually PUTS the find in (issue #3041),
 *  derived generically from that source's own Effect Script by
 *  `searchFindDestination` and passed in by the caller:
 *
 *  - `"graveyard"` — {@link graveyardFindWorth}, gated on reachability.
 *  - every other destination, AND an undeterminable one (`undefined` — an
 *    imperative `resolve()` tutor, an unusual script shape) — unchanged: a LAND
 *    is priced against the SEARCHER's own mana development (real board state —
 *    genuinely context-aware), which is what makes a fetchland pick sensible
 *    early and near-irrelevant when flooded; every other card reuses
 *    `prospectiveCardWorth` (OP_VALUERS-driven for a noncreature, issue #1433).
 *
 *  Shared by the `search-library` candidate generator's hint
 *  (`choiceCandidates.ts`, always context-free — a structural hint, not the
 *  final ordering score) AND the DSL `priorFor` provider (`choicePriors.ts`,
 *  which passes a real `contextAwareGrounding` — issue #1433 review finding
 *  2) so the two never drift apart on WHICH function they call, only on
 *  which `ctx` they ground it with. Both pass the SAME derived destination, so
 *  fixing the pricing here fixes the generator's top-K ADMISSION and the
 *  prior's ORDERING by construction — the admission half is the one a
 *  prior-only fix cannot reach (a graveyard-relevant find in a 50-card library
 *  can be pruned out of the answer set entirely, and then no reward corrects
 *  it). */
export function libraryTargetWorth(
    state: GameState,
    searcherId: string,
    card: CardInstanceState,
    ctx?: GroundingContext,
    pricing?: SearchPricing
): number {
    if (pricing?.destination === "graveyard")
        return graveyardFindWorth(state, card, pricing.recursionAccess);
    if (!card.types.includes("Land"))
        return prospectiveCardWorth(state, card, ctx);
    const searcher = getPlayer(state, searcherId);
    const lands = searcher.battlefield.filter((c) =>
        c.types.includes("Land")
    ).length;
    // The flooded floor is flat: past saturation no land outranks a real spell.
    if (lands >= LAND_SEARCH_SATURATION) return LAND_SEARCH_FLOODED;
    const curve = LAND_SEARCH_BASE - LAND_SEARCH_STEP * lands;
    // The differentiation fades with the same linear shape as the curve, so it
    // reaches zero exactly where the curve meets the floor and can never push a
    // land above a real spell at a saturated board.
    const fade = (LAND_SEARCH_SATURATION - lands) / LAND_SEARCH_SATURATION;
    return (
        curve +
        fade *
            (landSourceQuality(state, searcher, card) +
                (pricing?.handNeed
                    ? landHandNeed(state, searcher, card, ctx)
                    : 0))
    );
}

/** Absolute quality of a fetched land as a mana source: colour breadth and a
 *  non-mana activated ability, through `sourceQuality` — the derivation smart
 *  auto-tap already ranks sources by. A land with no mana ability reads 0, so
 *  it keeps the plain fetch-curve worth. */
function landSourceQuality(
    state: GameState,
    searcher: PlayerState,
    card: CardInstanceState
): number {
    return (
        LAND_QUALITY_SCALE *
        sourceQuality(
            card,
            searcher.battlefield,
            state.players.map((p) => ({
                playerId: p.id,
                battlefield: p.battlefield,
            })),
            DEFAULT_EVAL_WEIGHTS
        )
    );
}

/** Bonus for a land that supplies a colour the searcher's board cannot produce
 *  and the highest-worth card in the SEARCHER's own hand needs. Dominates
 *  {@link landSourceQuality}: a basic that is the decisive source outranks a
 *  dual adding only covered colours. Reads only `searcher.hand` (CR 402.3: the
 *  opponent's hand is never consulted). */
function landHandNeed(
    state: GameState,
    searcher: PlayerState,
    card: CardInstanceState,
    ctx?: GroundingContext
): number {
    const board = manaUnitsFor(state, searcher, { ignoreTapState: true });
    const boardColors = new Set<Color>();
    for (let i = 0; i < board.length; i++) {
        const unit = board[i];
        unit.forEach((c) => {
            boardColors.add(c);
        });
    }
    const offered = getProducibleColorsOnBoard(
        card,
        state.players.map((p) => ({
            playerId: p.id,
            battlefield: p.battlefield,
        })),
        0,
        false,
        state
    );
    const spare = [...offered].some((c) => !boardColors.has(c));
    if (!spare) return 0;
    let best = 0;
    const spellList = searcher.hand;
    for (let i = 0; i < spellList.length; i++) {
        const spell = spellList[i];
        if (spell.types.includes("Land")) continue;
        const cost = getInstanceManaCost(spell);
        if (coversCostColors(board, cost, { life: searcher.life })) continue;
        // A colour the cost demands that the board lacks: the cost stops being
        // blocked once every OTHER colour is present and only this one is not.
        const supplied = [...offered].some(
            (c) =>
                c !== "C" &&
                !boardColors.has(c) &&
                !coversCostColors(
                    board.concat(
                        NEEDABLE_COLORS.filter((o) => o !== c).map(
                            (o) => new Set<Color>([o])
                        )
                    ),
                    cost,
                    { life: searcher.life }
                )
        );
        if (!supplied) continue;
        best = Math.max(best, prospectiveCardWorth(state, spell, ctx));
    }
    // Never worth more than the spell it unlocks.
    return best >= LAND_NEED_MIN_SPELL_WORTH
        ? Math.min(LAND_NEED_BONUS, best)
        : 0;
}

// --- Context-aware grounding for a live choice node (issue #1433 review) ---
//
// `grounding.ts` ships TWO grounding modes but, before this fix, only
// `contextFreeGrounding` had a production caller — `contextAwareGrounding`
// existed with zero callers anywhere in `gre/`. This section is that first
// caller: it wires `ContextAwareResolvers` to the REAL `GameState` at a
// choice node, so a script whose magnitude depends on live board state (a
// `count`-scaled amount — "damage equal to the number of creatures you
// control") ranks correctly against the ACTUAL board instead of the
// context-free representative-1 floor. Deliberately narrow, not a full
// `matchesCardFilter` port: only the reads that are genuinely resolvable for
// a card that HASN'T been cast yet (no announced target, no bound object, no
// chosen X) are grounded against real state; everything else falls back to
// the same representative magnitude `contextFreeGrounding` already uses —
// documented per-branch below.

/** Representative fallbacks for a `forEach`/value read that genuinely cannot
 *  be resolved against real state at a choice node (a `bound` list, the
 *  announced-`targets` set, an unresolvable `X`/`ref` — none exist before
 *  the card is cast). Mirror `grounding.ts`'s `CF_ASSUMED_*` constants; not
 *  imported directly to keep this module's dependency on `grounding.ts`
 *  limited to the `GroundingContext`/`contextAwareGrounding` surface it
 *  actually calls. */
const CF_ASSUMED_COUNT_FALLBACK = 1;
const CF_ASSUMED_X_FALLBACK = 2;
const CF_ASSUMED_REF_FALLBACK = 2;

/** Resolves a fixed `EffectPlayerRef` ("controller" / "opponent") from
 *  `perspectivePlayerId`'s point of view. Every other ref shape
 *  ({target}/{controllerOf}/ref) needs an announced target or a bound
 *  object neither of which exists for a card that hasn't been cast —
 *  `undefined` signals "unresolvable", not "no player". */
function resolveFixedPlayerRef(
    state: GameState,
    perspectivePlayerId: string,
    ref: EffectPlayerRef
): string | undefined {
    if (ref === "controller") return perspectivePlayerId;
    if (ref === "opponent") return getOpponentId(state, perspectivePlayerId);
    return undefined;
}

/** Does this filter carry the DYNAMIC `{ ref }` subtype (issue #3721)? Such a
 *  filter is unreadable before the card resolves, and both board readers below
 *  take their representative-magnitude exit on it rather than pricing it at
 *  zero. Recurses into `any` clauses — an OR whose one usable branch is the
 *  dynamic one is just as unreadable. */
function hasDynamicSubtype(filter: EffectCardFilter | undefined): boolean {
    if (filter === undefined) return false;
    const st = filter.subtype;
    if (st !== undefined && typeof st === "object" && !Array.isArray(st)) {
        return true;
    }
    // CR 205.3m (issue #6618) — "shares a creature type with <object>" names
    // an object that only exists mid-resolution: the same unreadable shape.
    if (filter.sharesCreatureTypeWith !== undefined) return true;
    return (filter.any ?? []).some(hasDynamicSubtype);
}

/** Minimal card-filter match for a live board/graveyard count (issue #1433
 *  review finding 2) — type / excludeType / subtype ANDed, mirroring
 *  `EffectCardFilter`'s AND-of-fields / OR-within-field semantics
 *  (`interpreter.ts`'s `matchesCardFilter`). Deliberately narrower than the
 *  interpreter's full matcher: `name` (needs a `nameCard` binding),
 *  `manaValueAtMost`/`manaValueEquals` with a DYNAMIC `{ X: true }` (needs a
 *  chosen X), and `hasCounter` on a hand/library-adjacent shape are not
 *  resolvable pre-cast either way — this is a best-effort ORDERING read for
 *  the choice-node prior, never a legality check, so failing a dimension it
 *  can't evaluate closed (no match) is an acceptable, documented narrowing
 *  rather than a silent wrong answer. */
function matchesCountFilter(
    card: { types: readonly string[]; subtypes: readonly string[] },
    filter: EffectCardFilter | undefined
): boolean {
    if (!filter) return true;
    if (filter.any) {
        return filter.any.some((clause) => matchesCountFilter(card, clause));
    }
    const asArray = <T>(v: T | T[] | undefined): T[] | undefined =>
        v === undefined ? undefined : Array.isArray(v) ? v : [v];
    const types = asArray(filter.type);
    if (types && !types.some((t) => card.types.includes(t))) return false;
    const excludeTypes = asArray(filter.excludeType);
    if (excludeTypes && excludeTypes.some((t) => card.types.includes(t)))
        return false;
    // issue #3721 — a `{ ref }` subtype names a `chooseCreatureType` binding
    // that only exists mid-resolution. Refused rather than skipped: skipping
    // is this reader's documented fail-OPEN shape for a field it does not
    // evaluate, and here that would count EVERY permanent for "creatures of
    // the chosen type". The caller takes its own representative-magnitude exit
    // for this shape (`resolveCountSpecAgainstBoard`), so this branch is the
    // backstop, not the answer.
    const literalSubtypes: string | string[] | undefined =
        typeof filter.subtype === "object" && !Array.isArray(filter.subtype)
            ? undefined
            : filter.subtype;
    if (filter.subtype !== undefined && literalSubtypes === undefined) {
        return false;
    }
    const subtypes = asArray(literalSubtypes);
    if (subtypes && !subtypes.some((s) => card.subtypes.includes(s)))
        return false;
    // CR 205.3m (issue #6618) — unresolvable pre-cast; refused for the reason
    // the dynamic `subtype` is above.
    if (filter.sharesCreatureTypeWith !== undefined) return false;
    // manaValueAtMost/manaValueEquals/supertype/color/hasCounter/name: not
    // evaluated here (see doc comment) — a filter naming ONLY these fields
    // still matches on type/subtype alone, matching this reader's "best
    // effort" scope rather than failing closed on a dimension it never
    // claimed to support.
    return true;
}

/** The cards `spec.zone` names in ONE player's zone — EXHAUSTIVE over
 *  `EffectCountSpec["zone"]`, and the `never` default is the whole point. The
 *  permissive ternary this replaces (`zone === "battlefield" ? battlefield :
 *  graveyard`) FAILED OPEN on every zone member added after it was written:
 *  `zone: "library"` (issue #783) silently read the GRAVEYARD, i.e. a wrong
 *  bot valuation with nothing to catch it. A future zone member must now break
 *  the BUILD here instead. */
function countZoneCardsFor(
    state: GameState,
    playerId: string,
    zone: EffectCountSpec["zone"]
): readonly CardInstanceState[] {
    const player = getPlayer(state, playerId);
    switch (zone) {
        case "battlefield":
            return player.battlefield;
        case "graveyard":
            return player.graveyard;
        // CR 401 (issue #783) — a library count is a pure CARDINALITY read (the
        // validator rejects a `filter` there), so the pile size IS the count.
        case "library":
            return player.library;
        // CR 402.3 (issue #2006) — the hand is the library's twin here for the
        // UNFILTERED read: hidden zone, public SIZE, so the pile size IS the
        // count. Dark Suspicions' "the number of cards in that player's hand".
        // A FILTERED hand count (issue #2150) never reaches this switch — the
        // caller takes its own exit above, which is why the pile size stays
        // the whole answer here.
        //
        // What this reads is the pile's CARDINALITY, not real identities, and
        // that distinction is the whole reason it leaks nothing. Server-side
        // the pile happens to hold the real cards; in a CLIENT-side engine run
        // (the vs-AI Brain, ADR 0074) it is the rehydrated wire view, where a
        // non-viewer's hand is a run of opaque placeholders padded to the wire
        // length by `projectedToGameState` (`src/lib/ai/state-adapter.ts`).
        // Both give the same COUNT — which is exactly what a hand-size read is
        // entitled to (CR 402.3) and all it may ever use. That padding is load-
        // bearing: before it existed the adapter dropped the nulled hand
        // entirely and every client-side hand-size read returned 0.
        case "hand":
            return player.hand;
        default: {
            const exhaustive: never = zone;
            return exhaustive;
        }
    }
}

/** One player's `spec` count (CR 122), before the `times` multiplier. Shared by
 *  every scope branch of `resolveCountSpecAgainstBoard` so they can never
 *  disagree about what "the count" means. */
function countSpecForPlayer(
    state: GameState,
    playerId: string,
    spec: EffectCountSpec
): number {
    const matching = countZoneCardsFor(state, playerId, spec.zone).filter((c) =>
        matchesCountFilter(c, spec.filter)
    );
    // Delirium (CR 205) — distinct card TYPES among graveyard cards, not cards.
    return spec.zone === "graveyard" && spec.countTypes
        ? new Set(matching.flatMap((c) => c.types)).size
        : matching.length;
}

/** Real cardinality of `spec` (CR 122 counting, `EffectCount`'s `{ count }`
 *  construct) against the LIVE board — the genuinely context-aware read
 *  `contextFreeGrounding` can only approximate at a representative 1.
 *
 *  Every scope member of `EffectCountSpec` is threaded explicitly: an
 *  unhandled one used to fall through to the single-player branch and read the
 *  PERSPECTIVE player's zone, which answers a DIFFERENT question rather than
 *  admitting it can't answer this one. */
function resolveCountSpecAgainstBoard(
    state: GameState,
    perspectivePlayerId: string,
    spec: EffectCountSpec
): number {
    const times = spec.times ?? 1;
    // CR 608.2h (issue #3807) — a `picks`-narrowed count reads a binding that
    // only exists mid-resolution ("each land card discarded this way"). Before
    // the card is cast there is no picked set, and the live graveyard answers
    // a DIFFERENT question: every matching card ALREADY there, none of which
    // was discarded this way. Falls back to the representative magnitude the
    // context-free path uses, like the `bound`/`targets` selectors below — a
    // context-aware zero would price the clause BELOW the floor it exists to
    // refine (issue #1520). `times` is a printed literal and stays honest.
    if (spec.picks !== undefined) return times * CF_ASSUMED_COUNT_FALLBACK;
    // CR 122 — "in all graveyards" (Accumulated Knowledge, issue #985): SUM
    // every player's count. The graveyard+countTypes shape unions the TYPES
    // across players instead (four types split over two graveyards is four,
    // not eight).
    if (spec.acrossAllPlayers) {
        if (spec.zone === "graveyard" && spec.countTypes) {
            const types = new Set<string>();
            const pList = state.players;
            for (let i = 0; i < pList.length; i++) {
                const p = pList[i];
                const cList = countZoneCardsFor(state, p.id, spec.zone);
                for (let j = 0; j < cList.length; j++) {
                    const c = cList[j];
                    if (matchesCountFilter(c, spec.filter)) {
                        const tList = c.types;
                        for (let k = 0; k < tList.length; k++) {
                            const t = tList[k];
                            types.add(t);
                        }
                    }
                }
            }
            return times * types.size;
        }
        return (
            times *
            state.players.reduce(
                (sum, p) => sum + countSpecForPlayer(state, p.id, spec),
                0
            )
        );
    }
    // CR 122 (issue #783) — the SMALLEST per-player count: `acrossAllPlayers`'
    // MIN sibling, and exactly "SOME player's zone has N or fewer cards"
    // (Shelldock Isle's "if a library has twenty or fewer cards in it").
    // Mirrors `countSet`'s branch in the interpreter (`gre/effects/
    // interpreter.ts`) — `controller` is absent in this mode, so falling
    // through below silently priced the perspective player's own zone.
    if (spec.smallestAcrossPlayers) {
        const sizes = state.players.map((p) =>
            countSpecForPlayer(state, p.id, spec)
        );
        return times * (sizes.length > 0 ? Math.min(...sizes) : 0);
    }
    const pid = spec.controller
        ? (resolveFixedPlayerRef(state, perspectivePlayerId, spec.controller) ??
          perspectivePlayerId)
        : perspectivePlayerId;
    // CR 402.3 / 701.20a (issue #2150) — a FILTERED hand count reads the set
    // the card itself made public with a `reveal` DURING its own resolution
    // ("the number of cards of that color revealed this way", Darigaaz, the
    // Igniter). Before the card is cast that reveal has not happened, so for
    // ANOTHER player's hand there is nothing honest to read here, and the two
    // ways of answering anyway are both wrong:
    //   - `matchesCountFilter` does not evaluate `color` at all (it fails OPEN
    //     on that dimension), so a colour-filtered hand count would price at
    //     the WHOLE HAND SIZE — five cards of damage for a clause that deals
    //     one, the exact over-read this reader's `never` default exists to
    //     stop on the zone axis;
    //   - the type/subtype dimensions it DOES read would answer from the real
    //     hand server-side and from the opaque wire placeholders a client-side
    //     Brain run holds (`projectedToGameState`, ADR 0074) — one read, two
    //     answers, and the server's is information the bot has not been shown.
    // So it falls back to the representative magnitude, for exactly the reason
    // `picks` above does: the set it counts exists only mid-resolution.
    //
    // The perspective player's OWN hand is exempt: CR 402.3 lets a player look
    // at their own hand at any time, and `projectedToGameState` hands the
    // viewer their real cards, so that read is both honest and identical on
    // both sides of the authority boundary. The UNFILTERED hand count is
    // untouched either way — a cardinality every player may count.
    if (
        spec.zone === "hand" &&
        spec.filter !== undefined &&
        pid !== perspectivePlayerId
    ) {
        return times * CF_ASSUMED_COUNT_FALLBACK;
    }
    // CR 205.3m (issue #3721) — a `{ ref }` subtype names the type a
    // `chooseCreatureType` Op picks DURING the resolution this valuation is
    // pricing, so before the card is cast there is nothing to read. Same
    // representative fallback as `picks` and the filtered hand count above,
    // and for the same reason: the set it counts does not exist yet. Reading
    // the board anyway is the fail-open — `matchesCountFilter` would refuse
    // every card and price Luminescent Rain's "2 life for each permanent of
    // that type" at ZERO, below the context-free floor this reader refines
    // (#1520).
    if (hasDynamicSubtype(spec.filter)) {
        return times * CF_ASSUMED_COUNT_FALLBACK;
    }
    return times * countSpecForPlayer(state, pid, spec);
}

/** Real member count of `select` (`EffectForEachSelector`) against the LIVE
 *  board. `bound`/`targets` selectors need a resolution-time binding or an
 *  announced target that doesn't exist for a card that hasn't been cast —
 *  falls back to the SAME representative-1 magnitude `contextFreeGrounding`
 *  uses for those (documented "unresolvable pre-cast", not a wrong answer).
 *  `sourceId`, when given, honours `select.excludeSource` (issue #1957) the
 *  same way the interpreter's forEach-permanents branch does
 *  (`interpreter.ts`): applied AFTER `filter`/`controller` narrow the
 *  candidate set, a no-op when the source isn't itself among the matches —
 *  which is always true for the current caller (a pre-cast library/hand
 *  candidate is never on the battlefield yet), so leaving it `undefined`
 *  reproduces today's count exactly. */
function resolveForEachCountAgainstBoard(
    state: GameState,
    perspectivePlayerId: string,
    select: EffectForEachSelector,
    sourceId?: string
): number {
    // CR 205.3m (issue #3721) — a selector filtered by a `{ ref }` subtype is
    // the forEach twin of the `count` exit above: the type is picked by a
    // `chooseCreatureType` Op during the very resolution this is pricing, so
    // the board cannot answer yet and `matchesCountFilter` would refuse every
    // member. Tsabo's Decree's "destroy all creatures of that type that player
    // controls" would otherwise price as destroying NOTHING.
    if ("filter" in select && hasDynamicSubtype(select.filter)) {
        return CF_ASSUMED_COUNT_FALLBACK;
    }
    switch (select.set) {
        case "players":
            return state.players.length;
        case "permanents": {
            const pid = select.controller
                ? resolveFixedPlayerRef(
                      state,
                      perspectivePlayerId,
                      select.controller
                  )
                : undefined;
            const cards = pid
                ? getPlayer(state, pid).battlefield
                : state.players.flatMap((p) => p.battlefield);
            const matched = cards.filter((c) =>
                matchesCountFilter(c, select.filter)
            );
            const members =
                select.excludeSource && sourceId
                    ? matched.filter((c) => c.id !== sourceId)
                    : matched;
            if (!select.damagedBySourceThisGame) return members.length;
            // CR 120.1 — the source's damage history; a card not yet on the
            // battlefield has damaged nothing, so it prices as empty.
            const damaged = sourceId
                ? findPermanent(state, sourceId)?.damagedPermanentsThisGame
                : undefined;
            return members.filter((c) => damaged?.includes(c.id)).length;
        }
        case "graveyard": {
            const pid = select.controller
                ? resolveFixedPlayerRef(
                      state,
                      perspectivePlayerId,
                      select.controller
                  )
                : undefined;
            const cards = pid
                ? getPlayer(state, pid).graveyard
                : state.players.flatMap((p) => p.graveyard);
            return cards.filter((c) => matchesCountFilter(c, select.filter))
                .length;
        }
        case "bound":
        case "targets":
        case "eventAttackers":
            return CF_ASSUMED_COUNT_FALLBACK;
        // CR 607.2a — the pile stamped with the source; a card still in a
        // hidden zone has exiled nothing, so it prices as empty.
        case "exiledWithSource":
            return sourceId
                ? state.players
                      .flatMap((p) => p.exile)
                      .filter((c) => c.exiledBySourceId === sourceId).length
                : 0;
        // issue #1368 — N repetitions: the count's own pre-cast magnitude
        // (a literal is exact; a resolution-time binding falls back).
        case "times":
            return Math.max(
                0,
                resolveValueAgainstBoard(
                    state,
                    perspectivePlayerId,
                    select.count
                )
            );
    }
}

/** CR 208.1 — the live powers of the Bot's own creatures `filter` matches, or
 *  `null` when the value names another player's. */
function ownCreaturePowers(
    state: GameState,
    perspectivePlayerId: string,
    spec: EffectTotalPowerValue["totalPower"]
): number[] | null {
    if (spec.of !== "controller") return null;
    return getPlayer(state, perspectivePlayerId)
        .battlefield.filter(
            (c) =>
                c.types.includes("Creature") &&
                matchesCountFilter(c, spec.filter)
        )
        .map((c) => getEffectivePT(state, c).power);
}

/** Real magnitude of `v` (`EffectValue`) against the LIVE board where that is
 *  genuinely resolvable pre-cast (`count` — CR 122 counting), representative
 *  fallback everywhere else (an `X`/`ref`/`counters`/`manaValue`/`domain`/
 *  `kickerCount`/`additionalCostPaid`/`escaped`/`abilityResolutionCount` all need an announced
 *  cast, a bound object, or a resolving stack item — none exist for a card
 *  still in a hidden zone at a choice node). */
function resolveValueAgainstBoard(
    state: GameState,
    perspectivePlayerId: string,
    v: EffectValue
): number {
    if (typeof v === "number") return v;
    if ("count" in v)
        return resolveCountSpecAgainstBoard(
            state,
            perspectivePlayerId,
            v.count
        );
    if ("X" in v) return CF_ASSUMED_X_FALLBACK;
    // counters / kickerCount / additionalCostPaid — an object-scoped read with no bound
    // object or announced kicker pre-cast, same as `ref`/`manaValue`/`domain`
    // below. MUST mirror `contextFreeGrounding`'s floor (its
    // counters/kickerCount/additionalCostPaid branch falls through to
    // `CF_ASSUMED_REF`): a context-aware zero here priced a "damage equal to
    // charge counters" card at nothing in a tutor prior, strictly LESS informed
    // than the context-free floor it is supposed to refine (issue #1520).
    if ("counters" in v || "kickerCount" in v || "additionalCostPaid" in v)
        return CF_ASSUMED_REF_FALLBACK;
    if ("escaped" in v || "abilityResolutionCount" in v) return 1;
    // sacrificed (issue #2375) — the cost-sacrificed permanent's mana value /
    // power (CR 601.2f / 608.2h). No such permanent exists at a pre-cast
    // choice node, so the READ takes the same floor as the object-scoped reads
    // above; the `plus` LITERAL is static and is added on top. MUST mirror
    // `contextFreeGrounding`'s own `sacrificed` branch — a floor here that
    // dropped `plus` would be strictly LESS informed than the context-free
    // estimate it is supposed to refine (issue #1520).
    if ("sacrificed" in v) {
        return CF_ASSUMED_REF_FALLBACK + (v.sacrificed.plus ?? 0);
    }
    // lifeGainedThisTurn (CR 119.3, issue #1457) — a per-turn tally genuinely
    // resolvable off the live board, unlike the object-scoped reads below.
    // Only the `"controller"` selector is resolvable pre-cast (the caster IS
    // the perspective player); an `opponent` / announced-slot / ref selector
    // needs an announcement that doesn't exist yet at a choice node.
    if ("lifeGainedThisTurn" in v) {
        return v.lifeGainedThisTurn.of === "controller"
            ? (state.lifeGainedThisTurn?.[perspectivePlayerId] ?? 0)
            : CF_ASSUMED_REF_FALLBACK;
    }
    // cardsDrawnThisTurn (CR 121.1, issue #3240) — the per-turn draw tally,
    // resolvable off the live board exactly like `lifeGainedThisTurn` above,
    // and with the same selector caveat: only `"controller"` is resolvable
    // pre-cast (the caster IS the perspective player); any other selector
    // needs an announcement that doesn't exist yet at a choice node.
    if ("cardsDrawnThisTurn" in v) {
        return v.cardsDrawnThisTurn.of === "controller"
            ? (state.players.find((p) => p.id === perspectivePlayerId)
                  ?.drawnThisTurn?.length ?? 0)
            : CF_ASSUMED_REF_FALLBACK;
    }
    // lifeTotal (CR 119.1) — the controller's life is a live board fact; any
    // other selector needs an announcement that doesn't exist yet.
    if ("lifeTotal" in v) {
        return v.lifeTotal.of === "controller"
            ? (state.players.find((p) => p.id === perspectivePlayerId)?.life ??
                  CF_ASSUMED_REF_FALLBACK)
            : CF_ASSUMED_REF_FALLBACK;
    }
    // unspentMana (CR 106.4) — the controller's pool is a live board fact; any
    // other selector needs an announcement that doesn't exist yet.
    if ("unspentMana" in v) {
        const player =
            v.unspentMana.of === "controller"
                ? state.players.find((p) => p.id === perspectivePlayerId)
                : undefined;
        return player === undefined
            ? CF_ASSUMED_REF_FALLBACK
            : (floatingManaByColor(player)[v.unspentMana.type] ?? 0);
    }
    // nontokenCreaturesToGraveyardThisTurn (CR 700.4) — the controller's per-turn tally is a live board fact;
    // any other selector needs an announcement that doesn't exist yet.
    if ("nontokenCreaturesToGraveyardThisTurn" in v) {
        return v.nontokenCreaturesToGraveyardThisTurn.of === "controller"
            ? (state.players.find((p) => p.id === perspectivePlayerId)
                  ?.nontokenCreaturesToGraveyardThisTurn ?? 0)
            : CF_ASSUMED_REF_FALLBACK;
    }
    // creaturesDiedUnderControlThisTurn (CR 700.4) — the controller's per-turn tally is a live board fact;
    // any other selector needs an announcement that doesn't exist yet.
    if ("creaturesDiedUnderControlThisTurn" in v) {
        return v.creaturesDiedUnderControlThisTurn.of === "controller"
            ? (state.players.find((p) => p.id === perspectivePlayerId)
                  ?.creaturesDiedUnderControlThisTurn ?? 0)
            : CF_ASSUMED_REF_FALLBACK;
    }
    // sacrificedThisTurn (CR 701.21a) — the controller's per-turn record is a
    // live board fact; any other selector is not announced yet.
    if ("sacrificedThisTurn" in v) {
        return v.sacrificedThisTurn.of === "controller"
            ? (
                  state.players.find((p) => p.id === perspectivePlayerId)
                      ?.sacrificedThisTurn ?? []
              ).filter(typeLineMatcher(v.sacrificedThisTurn)).length
            : CF_ASSUMED_REF_FALLBACK;
    }
    if ("creaturesExiledUnderControlThisTurn" in v) {
        // The count is over opponents for the one card printing it (Vren).
        const of = v.creaturesExiledUnderControlThisTurn.of;
        const counted = state.players.find((p) =>
            of === "controller"
                ? p.id === perspectivePlayerId
                : p.id !== perspectivePlayerId
        );
        return of === "controller" || of === "opponent"
            ? (counted?.creaturesExiledUnderControlThisTurn ?? 0)
            : CF_ASSUMED_REF_FALLBACK;
    }
    // greatestPower / totalPower (CR 208.1) — the controller's own creatures
    // are a live board fact; any other selector needs an announcement that
    // doesn't exist yet.
    if ("greatestPower" in v) {
        const powers = ownCreaturePowers(
            state,
            perspectivePlayerId,
            v.greatestPower
        );
        return powers === null
            ? CF_ASSUMED_REF_FALLBACK
            : Math.max(0, ...powers);
    }
    if ("totalPower" in v) {
        const powers = ownCreaturePowers(
            state,
            perspectivePlayerId,
            v.totalPower
        );
        return powers === null
            ? CF_ASSUMED_REF_FALLBACK
            : powers.reduce((sum, power) => sum + power, 0);
    }
    // opponentsAttackedThisCombat (CR 702.121a) — the controller's declaration is a live board
    // fact; any other selector needs an announcement that doesn't exist yet.
    if ("opponentsAttackedThisCombat" in v) {
        return v.opponentsAttackedThisCombat.of === "controller"
            ? opponentsAttackedThisCombat(state, perspectivePlayerId)
            : CF_ASSUMED_REF_FALLBACK;
    }
    // difference (issue #2006) — both operands are terminals (a literal or a
    // `count`), and a `count` is exactly the member this function already
    // resolves genuinely against the live board, so the whole difference is
    // resolvable pre-cast. CR 107.1b: the result may be negative, and it is
    // returned SIGNED — the consuming Op's own clamp is what turns "the
    // opponent holds fewer cards than me" into a zero-value effect, and a
    // clamp here would instead price Dark Suspicions as if it always did
    // something.
    if ("difference" in v) {
        // A bound characteristic or a `sum` over a pick reads what an earlier
        // Op chose at resolution: nothing a pre-cast valuation can see.
        const unseen = (o: EffectDifferenceTallyOperand): boolean =>
            typeof o !== "number" && ("ref" in o || "sum" in o);
        if (unseen(v.difference.from) || unseen(v.difference.minus))
            return CF_ASSUMED_REF_FALLBACK;
        const operand = (o: EffectDifferenceTallyOperand): number => {
            if (typeof o === "number") return o;
            // issue #3240 — the third terminal `difference` accepts. Same
            // pre-cast resolvability rule as the standalone member above: the
            // controller's own tally is a live board fact, any other selector
            // is not announced yet.
            if ("cardsDrawnThisTurn" in o) {
                return o.cardsDrawnThisTurn.of === "controller"
                    ? (state.players.find((p) => p.id === perspectivePlayerId)
                          ?.drawnThisTurn?.length ?? 0)
                    : CF_ASSUMED_REF_FALLBACK;
            }
            if ("ref" in o || "sum" in o) return CF_ASSUMED_REF_FALLBACK;
            return resolveCountSpecAgainstBoard(
                state,
                perspectivePlayerId,
                o.count
            );
        };
        return operand(v.difference.from) - operand(v.difference.minus);
    }
    // plus (issue #12359) — `value` plus `add`, both a literal or a `count`,
    // each resolved through the same board read `difference` uses; the sum
    // of two non-negative terminals is non-negative (CR 107.1b).
    if ("plus" in v) {
        const operand = (o: EffectDifferenceOperand): number =>
            typeof o === "number"
                ? o
                : resolveCountSpecAgainstBoard(
                      state,
                      perspectivePlayerId,
                      o.count
                  );
        return operand(v.plus.value) + operand(v.plus.add);
    }
    // scaled (issue #2366) — a fixed multiplier times a terminal (X, a
    // literal, or a count), all genuinely resolvable pre-cast: `count` is the
    // same board-read `difference` already uses, and X falls back to the same
    // representative `CF_ASSUMED_X_FALLBACK` the bare `X` branch above uses
    // (MUST mirror it, not the generic `CF_ASSUMED_REF_FALLBACK` floor below —
    // the same wrong-magnitude concern `contextFreeGrounding` documents,
    // issue #1520).
    if ("scaled" in v) {
        return (
            resolveScaledOperandAgainstBoard(
                state,
                perspectivePlayerId,
                v.scaled.value
            ) * v.scaled.times
        );
    }
    // divide (issue #2385) — a terminal divided by a fixed divisor, rounded
    // per `rounding`. A literal or a `count` is genuinely resolvable pre-cast,
    // the same board-read `difference`/`scaled` already use; the cast-time X
    // takes the bare ref's representative fallback through the recursion.
    if ("divide" in v) {
        const quotient =
            resolveValueAgainstBoard(
                state,
                perspectivePlayerId,
                v.divide.value
            ) / v.divide.by;
        return v.divide.rounding === "up"
            ? Math.ceil(quotient)
            : Math.floor(quotient);
    }
    // ref / manaValue / domain / sum / setSize / boundCount — object-, player- or bound-set-scoped
    // reads with no resolvable object/announcement/binding pre-cast. MUST
    // mirror `contextFreeGrounding`'s own floor for each (issue #1520).
    return CF_ASSUMED_REF_FALLBACK;
}

/** One operand of a `scaled` value (issue #2366) resolved against the LIVE
 *  board where possible: a literal reads back verbatim, a `count` resolves
 *  genuinely (the same `resolveCountSpecAgainstBoard` `difference` uses), and
 *  `X` falls back to the representative `CF_ASSUMED_X_FALLBACK` — no
 *  announced cast exists yet at a choice node (mirrors the bare-`X` branch of
 *  `resolveValueAgainstBoard`). */
function resolveScaledOperandAgainstBoard(
    state: GameState,
    perspectivePlayerId: string,
    operand: EffectScaledOperand
): number {
    if (typeof operand === "number") return operand;
    if ("X" in operand) return CF_ASSUMED_X_FALLBACK;
    // issue #3813 — a bound numeric ref (`$flips`) has no value before the
    // Op that binds it runs: the same representative floor every other
    // dynamic ref read takes in `resolveValueAgainstBoard`.
    // A bound set's size likewise: nothing has bound the set yet.
    if ("ref" in operand || "setSize" in operand) {
        return CF_ASSUMED_REF_FALLBACK;
    }
    return resolveCountSpecAgainstBoard(
        state,
        perspectivePlayerId,
        operand.count
    );
}

/** The FIRST production caller of `contextAwareGrounding` (issue #1433
 *  review finding 2 — it shipped with zero callers). Grounds the `priorFor`
 *  seam's OP_VALUERS reads against the REAL `GameState` at a live choice
 *  node, from `perspectivePlayerId`'s point of view (the player who will
 *  end up with the card — the searcher at a `search-library` node, the
 *  discarder at a `may-pay` node). A `count`-scaled script ("damage equal to
 *  the number of creatures you control") now prices differently on an empty
 *  board vs. a crowded one, which `contextFreeGrounding`'s representative-1
 *  floor can never distinguish. `sourceId` — the instance id of the card
 *  whose script is being scored — is forwarded to `resolveForEachCount` so a
 *  `permanents` selector's `excludeSource` (issue #1957) is honoured when the
 *  scored card IS a battlefield member (an ability script); omitted by
 *  every current caller, all of which score a pre-cast candidate. */
export function contextAwareGroundingForChoice(
    state: GameState,
    perspectivePlayerId: string,
    sourceId?: string
): GroundingContext {
    return contextAwareGrounding({
        resolveValue: (v) =>
            resolveValueAgainstBoard(state, perspectivePlayerId, v),
        resolveIsSelf: (ref) => {
            if (ref === "controller") return true;
            if (ref === "opponent") return false;
            if (isDamagedPlayerRef(ref)) return false;
            // {target}/{controllerOf}/ref — no announced target/bound object
            // pre-cast; a card's own effect is, by construction, something
            // its future caster wants to happen (mirrors
            // `contextFreeGrounding`'s "self" default).
            return true;
        },
        resolveForEachCount: (select) =>
            resolveForEachCountAgainstBoard(
                state,
                perspectivePlayerId,
                select,
                sourceId
            ),
        // Issue #11273 — a token Op reads the doubled count a doubler under
        // the tokens' controller makes (CR 614.1a / 111.2).
        resolveTokenYield: seatTokenYield(state, perspectivePlayerId),
        // Issue #13240 — a counter Op reads the count a counter-placement
        // replacement under the recipient's controller makes (CR 614.1a).
        resolveCounterYield: seatCounterYield(state, perspectivePlayerId),
    });
}
