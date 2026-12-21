// The Weight Fit — Eval Pairs in, an `EvalWeights` vector out (issue #3401,
// PRD #3397, ADR 0124 §3).
//
// ADR 0124 states it in one line: "each Eval Pair is a constraint
// `w · (x(right) − x(other)) ≥ δ`; the fit minimises a hinge loss plus
// `λ‖w − w0‖²` toward the current vector, under sign constraints and a fixed
// numeraire (life), by a fixed number of gradient steps. Same verdicts, same
// weights, to the bit." Everything below is the four decisions that line
// leaves open, each with the reason it went the way it did.
//
// ── 1. WHAT THE CONSTRAINT IS MEASURED ON ────────────────────────────────
// A pair carries `basis` (`x(right) − x(other)`, read at w₀) AND a residual:
// the margin points no fittable weight scales — a creature's Forge body
// value, a hand card sitting on its clamp, the Danger Clock, a terminal
// magnitude (`features.ts`). The number the 1-ply decider actually orders on
// is the SUM, so the constraint the fit solves is
//
//     ĝ(w)  =  w · basis  +  r        with  r = pair.delta − pair.fittableDelta
//
// and NOT `w · basis ≥ δ` on its own. The difference is not cosmetic: a pair
// whose residual already separates the candidates by 300 points needs no
// weight movement at all, and a fit blind to `r` would keep pushing weights
// to re-buy separation the position already has. `ĝ(w₀) = pair.delta` by
// construction, so the fit starts from exactly the ordering the report
// printed.
//
// `r` is treated as a constant. It is not one — it moves with the weights
// through `latentBoardFor`'s ratio (`features.ts`' header) — which is the
// whole reason for decision 3.
//
// ── 2. THE LOSS IS A SQUARED HINGE, AND THE COORDINATES ARE RELATIVE ─────
// Squared, `max(0, 1 − ĝ/δ)²`, because the fit is a FIXED number of gradient
// steps. Plain hinge has a discontinuous gradient exactly at the margin, so a
// fixed-step descent chatters across it and the vector that gets committed
// depends on which side the last step happened to land — which is a
// reproducibility guard that reds on nothing but arithmetic. The squared form
// is convex with a Lipschitz gradient, so a step of 1/L descends monotonically
// and the step count is a real stopping point. Divided by `δ` first, so the
// loss is dimensionless and `λ` means the same thing whatever the margin is.
//
// The optimisation variable is NOT `w` but the RELATIVE displacement
//
//     u_k  =  (w_k − w0_k) / s_k       s_k = |w0_k| (1 where w0_k = 0)
//
// because the vector spans four orders of magnitude — `latent.boardRemoval`
// 160 against `graveyardReachFraction` 0.15 — and one shared step size over
// absolute coordinates would move the big weights by rounding error while
// sending the small ones through zero. In `u` every coordinate means "this
// fraction of what the weight already is", the L2 penalty `λ‖u‖²` is the
// scale-free "don't move far from w₀" the ADR asks for, and the sign
// constraint `w ≥ 0` is just `u_k ≥ −1`.
//
// A coordinate no pair loads keeps gradient `2λu_k`, so starting at `u = 0`
// the DESCENT leaves it exactly zero — "a single pair moves only the weights
// it loads" holds by construction there, not by tolerance. The PROJECTION is
// the one exception and it is deliberate: a band couples two coordinates, so a
// pair that loads one side of a band can move the other. Measured, on a pair
// whose basis is `manaWeight −20` and exactly zero everywhere else:
// `manaWeight 12 → 6.06` (loaded) drags `tappedManaWeight 9 → 5.06` (basis 0),
// because the band is a constraint on their DIFFERENCE. The contract test
// covers both halves — an unbanded key that must not move at all, and a banded
// one that may.
//
// The descent guarantee that goes with the fixed step is exact only while the
// PROJECTION is exact, and `project` is an alternating box↔band projection —
// which lands in the intersection but not necessarily at its nearest point.
// Measured on the registry corpus the box clamp fires zero times in 4000 steps
// (max |u| 0.301 against a trust region of 0.5), so the alternation degenerates
// to the single half-space projection, which IS exact, and the loss is monotone
// to 1.8e-15. A caller TIGHTENING `trustRegion` leaves that regime and gets
// convergence into the feasible set without the monotonicity proof.
//
// ── 3. THE TRUST REGION IS A MEASUREMENT, NOT A TASTE ────────────────────
// `basis` is a derivative at w₀, so `ĝ` is a first-order prediction and is
// only worth trusting near w₀. `features.ts` measured the error: on the Stone
// Rain position, moving `permanentWeight` by 50% the decomposition predicts
// 53.8074 against an actual 53.7778 — 0.055%. So the box `|u_k| ≤ 0.5` is the
// region where the model the fit optimises is the model the engine runs; the
// default is that measured number and the option exists so a caller can
// tighten it, never to pretend the linearisation reaches further.
//
// ── 4. CONTRADICTORY PAIRS ARE KEPT IN THE LOSS ──────────────────────────
// Two pairs whose basis directions are exact negatives cannot both be
// satisfied by ANY `w`. It is tempting to drop them so the fit stops being
// tugged both ways — and it is exactly the wrong move: dropping one is the
// fit silently deciding which of two human verdicts is wrong, which is the
// judgement ADR 0124 reserves for a person reading the report. They stay in,
// the penalty bounds how far the tug can pull, and they are REPORTED. On
// today's registry corpus that is 170 couples over 175 pairs — the corpus is
// very nearly self-cancelling, so `λ‖u‖²` is doing most of the work of
// choosing the answer. Most of them are the combat positions that differ only
// in a life total `ScenarioSpec` cannot yet carry (issue #2147): a finding
// about the corpus, not about the weights.

import {
    terminalMagnitude,
    type EvalWeights,
    type LatentWeights,
} from "../evalWeights";
import { REPRESENTATIVE_VICTIM_BODY } from "../representativeVictim";
import type { GeneratedWeights } from "../generatedVector/committedWeights";
import {
    FITTABLE_WEIGHT_KEYS,
    weightValue,
    type FittableWeightKey,
    type NamedBasis,
} from "./features";
import type { EvalPair } from "./evalPairs";
import {
    contradictoryCouples,
    SATISFIED_EPS,
    type Contradiction,
} from "./report";
import { verdictIdOf } from "./identity";
import { pairSplitRefusals } from "./heldOut";
import { minimalPairStandings } from "./minimalPair";
import { DISCRIMINANT_KINDS, type Discriminant, type Verdict } from "./types";

/**
 * The separation a pair must reach, in `evaluate` margin points.
 *
 * DERIVATION. The scale is Forge's, pinned by `evaluate.ts`: one life is 8,
 * one permanent 5, a vanilla 2/2 ≈ 170. A margin has to clear two floors and
 * stay under one ceiling:
 *
 *   - above the TIE floor. Two candidates inside `outcomeEps` of each other
 *     are decided by rollout noise (`/bot-change` phase 0, step 2), and the
 *     smallest real material distinction the evaluation draws — one permanent
 *     — is 5 points. A margin of that order asks the evaluation only to have
 *     an opinion, not to hold it.
 *   - above the JITTER floor. `manaDevWeight` flipping one land on or off
 *     curve is 12 points, `tappedManaWeight` tapping a source 9; a margin
 *     under ~30 would be bought back by an irrelevant land drop.
 *   - below a CREATURE. At 170, a margin of that size would demand that every
 *     judged move beat its alternatives by a whole 2/2 — and most verdicts are
 *     about positions where the right move is better by a permanent and a
 *     card, not by a creature. A margin above the ceiling makes correct pairs
 *     read as violations and drags the weights toward satisfying them.
 *
 * 100 points sits in the band: an order of magnitude over the jitter floor,
 * two thirds of a 2/2, and — the number PRD #3397 names — the order of the
 * 205-point gap that kept Stone Rain uncast (issue #3322). It is a
 * SEPARATION, not a prediction: the fit never claims the right move is worth
 * 100 more, only that the evaluation must not be within 100 of getting the
 * order wrong.
 */
export const FIT_MARGIN = 100;

/** How far, as a fraction of its own size, one weight may move. The measured
 *  edge of the first-order model — see the header, decision 3. */
export const FIT_TRUST_REGION = 0.5;

/** Pull toward `w0`, over the dimensionless relative coordinates. Swept on
 *  the registry corpus (168 pairs) at the committed margin and trust region:
 *
 *      λ      pairs satisfied   ‖u‖∞   verdicts fully ordered
 *      0.01   see the PR's sweep table — the fit's own report prints all four
 *      0.1    columns, and the committed value is the knee of that curve.
 *
 *  Sized so the fit buys the pairs a weight can actually reach without
 *  driving every reachable coordinate to the trust-region wall: a vector
 *  pinned on the box boundary is a vector the linearisation no longer
 *  describes, whatever its pair count says. */
export const FIT_LAMBDA = 0.05;

/** Fixed step count. Convex, Lipschitz gradient, step `1/L`: the iterate is
 *  monotone and converged long before this, so the number is a ceiling rather
 *  than a tuning knob — and it is FIXED because a convergence-threshold stop
 *  makes the committed vector depend on a float comparison. */
export const FIT_STEPS = 4_000;

/** The weight held fixed to pin the scale. Without it, multiplying the whole
 *  vector by a constant scales every `w · basis` and satisfies pairs for free
 *  — the fit would grow without bound and mean nothing (ADR 0124 §3, "a fixed
 *  numeraire (life)"). */
export const FIT_NUMERAIRE: FittableWeightKey = "lifeWeight";

/**
 * The pull of every generated column's weight toward ZERO (ADR 0186,
 * Decision 1), over its coordinate `v_c = g_c / δ` — the weight in margins
 * per unit of the column.
 *
 * DERIVATION. At the optimum `∂/∂v_c` of the loss is zero, so
 *
 *     v_c  =  (1 / (n·λ_gen)) · Σ_p h_p · x_pc
 *
 * with `h_p ≤ 1` the hinge of pair `p` and `x_pc` the column's signed unit
 * difference on it. A column loaded by `k` of `n` pairs, one unit each, all
 * of them at the hinge, earns at most `δ·k / (n·λ_gen)` margin points a unit.
 * At `λ_gen = 1` and the registry corpus' ~150 pairs, a column ONE pair loads
 * earns under 0.7 of a point — below one permanent (5), the smallest real
 * distinction the Evaluation draws, so it stays silent — while one loaded by a
 * pair in five earns ~20 points. That is the property the ADR asks for: a
 * column with few examples says nothing. Twenty times `FIT_LAMBDA`, which pulls
 * a weight that already has a price; a generated column has none to start
 * from. A sweep knob of the runner (`BLADE_FIT_GEN_LAMBDA`), never read by
 * the Bot.
 */
export const GENERATED_FIT_LAMBDA = 1;

/** The Card Residual's pull toward zero, over the same coordinate as a
 *  generated column's (`GENERATED_FIT_LAMBDA`): ten times stronger, so by the
 *  same derivation a card needs ten times the examples a column does before
 *  its residual is worth one permanent. The escape hatch is meant to be hard
 *  to open (ADR 0186, Decision 4). */
export const CARD_RESIDUAL_LAMBDA = 10;

/** The hard cap on one Card Residual, in margin points a unit: HALF the fit's
 *  margin. A residual alone then never separates a pair — a pair it finishes
 *  is at least half separated by the mechanics already — and no card's
 *  correction reaches a creature's worth (~170). A residual AT the cap is the
 *  report's loudest line: the data wanted more than the hatch may give. */
export const CARD_RESIDUAL_CAP = FIT_MARGIN / 2;

/**
 * Orderings the vector must keep whatever the verdicts say, as a band on the
 * DIFFERENCE of two weights.
 *
 * These are not preferences a judge could overrule: they are structure the
 * evaluation's own arithmetic depends on, and a fit that walks through one
 * produces a vector that is wrong in a way no pair count can see. Each entry
 * says which two weights, the band their difference must stay in, and where
 * the band's ends were measured — never a taste.
 *
 * The one entry today is the one the registry corpus actually pushed through.
 * The verdicts want the cost of TAPPING a source down (PRD #3397 story 12:
 * "casting a spell should stop being charged more than its effect can ever
 * return" — a cast taps sources, and the evaluation charges for every one of
 * them), and left alone the fit takes `tappedManaWeight` PAST `manaWeight`,
 * making a tapped source worth more than an untapped one. That the fit is
 * pushing the right way and overshoots is the whole reason this is a
 * constraint and not a finding to report.
 */
const FIT_BANDS: readonly {
    /** The first weight of the couple. */
    a: FittableWeightKey;
    /** The second one. `a − b` must stay inside `[min, max]`. */
    b: FittableWeightKey;
    min: number;
    max: number;
}[] = [
    {
        // CR 502.3 — a tapped source untaps in its controller's next untap
        // step, so it is strictly less available NOW and strictly more than
        // worthless. Both ends are `tappedManaWeight`'s own documented bounds
        // (`evalWeights.ts`), and both are load-bearing in the suite:
        //
        //  - FLOOR 1, and it is BINDING — say so rather than imply it was
        //    derived. The committed vector sits exactly on it (diff =
        //    1.000000), so these two weights are set by this constant and not
        //    by any verdict; with the band removed the corpus takes the pair
        //    to −2.598, i.e. the inversion. What the suite actually demands is
        //    only `cost > 0` (`evaluate.bot.test.ts`, three tapped sources).
        //    The 1 is the judgement on top of that: a gap below one margin
        //    point is smaller than every distinction the evaluation otherwise
        //    draws — a permanent is 5, a life point 8 — so at that size "an
        //    untapped source outranks a tapped one" is true in float
        //    arithmetic and false in play. It is the number to revisit first
        //    when the corpus stops being nearly self-cancelling.
        //  - CEILING 5.7, STRICTLY under the measured issue-#3377 bound. Same
        //    test: four tapped sources must come in under the +23 that trace's
        //    activation was worth, or no mana-costed activation can ever pay
        //    for itself — and that assertion is `< 23`, strict. 4 × 5.75 is 23
        //    exactly, so a fit landing on a 5.75 ceiling reds the suite on the
        //    sign of a float error; `bandViolations`' rounding slack would put
        //    it over outright. 4 × 5.7 = 22.8 leaves the strict bound real.
        //  - CEILING 1.5 since issue #4761, BELOW that bound and binding for a
        //    second reason: the difference is what TAPPING a renewable source
        //    costs, and it must stay under what SPENDING a finite source's
        //    charge costs (`finiteManaUseWeight`, 4 in the prior — a charge
        //    never comes back, a tap does at the next untap step, CR 502.3 /
        //    118.3). The comparison is not one tap against one charge: a
        //    finite source is priced ONLY by its charges (`manaSourceTermFor`
        //    skips it), and one charge of a depletion land yields TWO mana, so
        //    it stands in for TWO renewable taps. Measured on the blade board
        //    ("depletion land: pays the two-drop with the basics"): the
        //    basics' world trails the charge's world by exactly
        //    `2·gap − finiteManaUseWeight` at 1-ply (−2.0 at gap 3, −3.8 at
        //    gap 3.9). The first promotion of the owner's verdicts took the gap
        //    to 5.7, then 3.9, and the Bot paid its two-drop with the charge
        //    on every seed. So the ceiling is `(4 − 1) / 2`: the charge must
        //    outprice two taps by the same one margin point the FLOOR above
        //    demands of any distinction the evaluation draws. The relation
        //    spans THREE weights, which a band cannot state, so the ceiling
        //    reads `finiteManaUseWeight`'s prior and `evalWeights.bot.test.ts`
        //    asserts the relation itself on the committed vector: a fit that
        //    moves the charge below 4 reds there instead of shipping the
        //    inversion.
        a: "manaWeight",
        b: "tappedManaWeight",
        min: 1,
        max: 1.5,
    },
    {
        // A removal spell in hand is worth LESS than the permanent it takes
        // off the board, or announcing it is a loss and the search passes
        // (issue #3322). A single-target removal's latent worth is
        // `latent.boardRemoval × victimLoss / representativeVictimLoss`
        // (`latentBoard.ts`), so that holds for EVERY victim exactly when one
        // `boardRemoval` unit costs less than the representative victim's own
        // realised loss, `REPRESENTATIVE_VICTIM_BODY + permanentWeight`. The
        // ceiling keeps it one margin point under that, the same judgement
        // as the floor above. Not binding at the prior; a refit pushing the
        // unit past its own victim reaches it. No floor: only the ceiling is
        // the invariant, and the sign floor already keeps the unit positive.
        a: "latent.boardRemoval",
        b: "permanentWeight",
        min: -Infinity,
        max: REPRESENTATIVE_VICTIM_BODY - 1,
    },
];

/** Decimals the fitted vector is rounded to before it is returned.
 *
 *  The committed weights are a SOURCE LITERAL that a guard re-derives and
 *  compares bit-for-bit, so the fit's output has to be a number a human can
 *  type back. `Math.round(v * 1e6) / 1e6` divides two exactly-representable
 *  values, so IEEE-754 returns the nearest double to the decimal — the same
 *  double the literal `12.345678` parses to. Rounding is the LAST step, so it
 *  is part of the fit's contract and not a cosmetic applied afterwards. */
const ROUND_DECIMALS = 6;

function roundWeight(v: number): number {
    const scale = 10 ** ROUND_DECIMALS;
    return Math.round(v * scale) / scale;
}

export type WeightFitOptions = {
    margin?: number;
    lambda?: number;
    steps?: number;
    trustRegion?: number;
    /** The weight pinned to fix the scale. `null` pins nothing — for a test
     *  that wants to watch the scale run away, never for a committed fit. */
    numeraire?: FittableWeightKey | null;
};

type ResolvedOptions = Required<Omit<WeightFitOptions, "numeraire">> & {
    numeraire: FittableWeightKey | null;
};

/** One weight's movement across the fit. */
export type WeightMovement = {
    key: FittableWeightKey;
    before: number;
    after: number;
    /** `(after − before) / s_k` — the relative coordinate the fit optimises,
     *  and the one to read: an absolute delta of 8 is nothing on
     *  `latent.boardRemoval` and a 90% swing on `lifeWeight`. */
    relative: number;
};

/** What the fit did to one pair. `predicted` is `w · basis + r` at the fitted
 *  vector — a FIRST-ORDER prediction, which is why the runner re-derives the
 *  real report at the fitted weights rather than trusting this column. */
export type FitPairOutcome = {
    pair: EvalPair;
    before: number;
    predicted: number;
    satisfiedBefore: boolean;
    satisfiedAfter: boolean;
};

export type WeightFitResult = {
    /** The fitted vector: `w0` with every fittable key replaced, rounded. */
    weights: EvalWeights;
    /** Every fittable weight, in `FITTABLE_WEIGHT_KEYS` order. */
    movement: WeightMovement[];
    /** One per input pair, same order. */
    outcomes: FitPairOutcome[];
    /** Pairs whose predicted gap is still under the margin — the subset of
     *  `outcomes` a reader has to look at. */
    violated: FitPairOutcome[];
    /** Pairs left out of the descent: a terminal gap against the verdict
     *  (`isTerminalAgainst`). In practice a subset of `violated`: the trust
     *  region cannot close a gap of `terminalMagnitude`. */
    terminal: FitPairOutcome[];
    /** Couples that no vector can satisfy together: anti-parallel basis
     *  directions. Reported, never dropped (header, decision 4). */
    contradictions: Contradiction[];
    lossBefore: number;
    lossAfter: number;
    /** Pairs strictly ordered correctly (`> 0`) before / after — the ordering
     *  the decider makes, which is a weaker bar than the margin. */
    orderedBefore: number;
    orderedAfter: number;
    /** Pairs at or above the margin before / after. */
    separatedBefore: number;
    separatedAfter: number;
    options: ResolvedOptions;
    /** The generated columns' part of the fit, when the fit was handed one. */
    generated?: GeneratedFitOutcome;
};

/** The generated columns a fit prices (ADR 0186, Decisions 1 and 4): one
 *  basis per pair, in `pairs` order (`pairGeneratedBases`), and the pull to
 *  zero. */
export type GeneratedFitInput = {
    bases: readonly NamedBasis[];
    /** Default `GENERATED_FIT_LAMBDA`. */
    lambda?: number;
};

/** One generated column's fitted weight, in margin points a unit. */
export type GeneratedColumnWeight = { name: string; weight: number };

export type GeneratedFitOutcome = {
    lambda: number;
    /** Every column some fitted pair loads, in code-unit name order. */
    columns: readonly string[];
    /** The fitted table: every column whose rounded weight is not zero, by
     *  name — the shape the Evaluation reads (`EvalWeights.generatedWeights`).
     *  Never committed by the fit: this ticket's arm only reports it. */
    table: GeneratedWeights;
    /** `table` as rows, largest `|weight|` first, ties by name. */
    moved: readonly GeneratedColumnWeight[];
    /** Columns some pair loads whose weight rounded to zero. */
    zero: number;
};

/** Ceiling on the box↔band alternations one projection runs.
 *
 *  Both sets are convex, so alternating projection converges into their
 *  intersection — but not in one round when a band's correction walks a weight
 *  through the sign floor: the two then take turns, the residual shrinking
 *  geometrically (measured ratio 0.36 on the worst hand-built case, so 8
 *  rounds leave 2.8e-4 and 64 leave float noise). The loop exits as soon as a
 *  round moves nothing, which is the FIRST round on every ordinary position,
 *  so the ceiling costs nothing where it is not needed and it is FIXED so the
 *  fit stays deterministic. */
const PROJECTION_ROUNDS = 64;

/** Project the coordinates back onto the constraint set: the trust region and
 *  the sign constraint (a box), and the declared structural bands.
 *
 *  Ends on the BOX so the sign constraint holds exactly — a negative price for
 *  mana is not a near-miss, it is nonsense. The bands are then verified on the
 *  vector `fitWeights` returns, so a box and a band that genuinely cannot both
 *  hold throw rather than quietly resolve in the box's favour. */
function project(
    u: number[],
    w0: EvalWeights,
    scale: number[],
    frozen: boolean[],
    trustRegion: number,
    floor: number[]
): void {
    for (let round = 0; round < PROJECTION_ROUNDS; round++) {
        projectBox(u, frozen, trustRegion, floor);
        if (!projectBands(u, w0, scale, frozen)) break;
    }
    projectBox(u, frozen, trustRegion, floor);
}

/** Clip every free coordinate to the trust region and to `w_k ≥ 0`. */
function projectBox(
    u: number[],
    frozen: boolean[],
    trustRegion: number,
    floor: number[]
): void {
    for (let k = 0; k < u.length; k++) {
        if (frozen[k]) continue;
        // The trust region, then the sign constraint. At the default trust
        // region the sign floor is already slack, and it is enforced anyway
        // because a caller widening the region must not be able to buy a
        // negative price for life or mana.
        if (u[k] > trustRegion) u[k] = trustRegion;
        if (u[k] < -trustRegion) u[k] = -trustRegion;
        if (u[k] < floor[k]) u[k] = floor[k];
    }
}

/** The `u_k` at which `w_k` reaches zero — the sign constraint in the fit's own
 *  coordinates.
 *
 *  NOT the constant `−1`. `w_k = w0_k + s_k·u_k` with `s_k = |w0_k|`, so `−1`
 *  is the zero crossing only for a STRICTLY POSITIVE prior: at `w0_k = 0` the
 *  scale falls back to 1 and `−1` prices the weight at −1, and at a negative
 *  prior it clamps FURTHER negative. Neither is reachable from today's
 *  `FIT_BASE_EVAL_WEIGHTS` (every fittable prior is positive) and a latent
 *  dimension priced at 0 is entirely plausible — which is exactly when a
 *  hardcoded `−1` would ship a negative unit price. */
function signFloorOf(w0: EvalWeights, key: FittableWeightKey): number {
    const v = weightValue(w0, key);
    // A negative prior has no zero crossing below it, so the sign floor is not
    // a lower bound on `u` at all; the trust region is what bounds it.
    if (v < 0) return -Infinity;
    return v === 0 ? 0 : -1;
}

/** Every fittable weight the vector prices below zero, or moves outside the
 *  trust region. */
function boxViolations(
    weights: EvalWeights,
    w0: EvalWeights,
    trustRegion: number
): string[] {
    const slack = 2 * 10 ** -ROUND_DECIMALS;
    const out: string[] = [];
    const keyList = FITTABLE_WEIGHT_KEYS;
    for (let i = 0; i < keyList.length; i++) {
        const key = keyList[i];
        const after = weightValue(weights, key);
        const before = weightValue(w0, key);
        if (before >= 0 && after < -slack) {
            out.push(`${key} = ${after} is a negative price`);
            continue;
        }
        const scale = before === 0 ? 1 : Math.abs(before);
        const moved = Math.abs((after - before) / scale);
        if (moved > trustRegion + slack) {
            out.push(
                `${key} moved ${(100 * moved).toFixed(1)}%, outside the ±${100 * trustRegion}% trust region`
            );
        }
    }
    return out;
}

/** Every fittable weight that is not a finite number. */
function nonFiniteWeights(weights: EvalWeights): string[] {
    const out: string[] = [];
    const keyList = FITTABLE_WEIGHT_KEYS;
    for (let i = 0; i < keyList.length; i++) {
        const key = keyList[i];
        const v = weightValue(weights, key);
        if (!Number.isFinite(v)) out.push(`${key} = ${v} is not finite`);
    }
    return out;
}

/** Structural equality over every fittable weight — key-order free, unlike a
 *  `JSON.stringify` comparison, so reordering a literal cannot make two equal
 *  vectors read as different. */
export function fittableWeightsEqual(a: EvalWeights, b: EvalWeights): boolean {
    return FITTABLE_WEIGHT_KEYS.every(
        (key) => weightValue(a, key) === weightValue(b, key)
    );
}

/**
 * How far apart two fits of ONE lock may land and still be the same fit: a
 * relative move per fittable weight. The fit reads the committed weights on
 * paths that never take the fit base (a settle's choice answers, the card
 * values' latent discounts), so writing a refit moves the next one: measured
 * 2026-12-21 at most 6e-7 relative, converged after two refits, where a lock
 * the weights lag moved them 1e-4 to 7e-2 (issue #13849).
 */
export const FIT_REPRODUCTION_TOLERANCE = 1e-5;

export type WeightLag = {
    key: FittableWeightKey;
    committed: number;
    fitted: number;
};

/** Every fittable weight `fitted` moves past `tolerance` (relative) from
 *  `committed`, in `FITTABLE_WEIGHT_KEYS` order: empty when the committed
 *  weights are the fit of the lock they were fitted from. */
export function fittedWeightsLag(
    committed: EvalWeights,
    fitted: EvalWeights,
    tolerance: number = FIT_REPRODUCTION_TOLERANCE
): WeightLag[] {
    const out: WeightLag[] = [];
    for (let i = 0; i < FITTABLE_WEIGHT_KEYS.length; i++) {
        const key = FITTABLE_WEIGHT_KEYS[i];
        const a = weightValue(committed, key);
        const b = weightValue(fitted, key);
        const scale = Math.max(Math.abs(a), Math.abs(b));
        if (Math.abs(a - b) > tolerance * scale || !Number.isFinite(b)) {
            out.push({ key, committed: a, fitted: b });
        }
    }
    return out;
}

/** One line per lagging weight, for the refit check's refusal. */
export function formatWeightsLag(lag: readonly WeightLag[]): string {
    return lag
        .map((l) => `  ${l.key}: committed ${l.committed}, fit ${l.fitted}`)
        .join("\n");
}

/** Euclidean projection onto each band, in the relative coordinates. The
 *  difference `w_a − w_b` is linear in `u` with gradient `(s_a, −s_b)`, so a
 *  violation is corrected by the shortest step along that gradient. A
 *  coordinate the numeraire has frozen takes no share of the correction, which
 *  the other one then pays alone. Returns whether anything moved, so the
 *  alternation stops on the first round that finds every band already met. */
function projectBands(
    u: number[],
    w0: EvalWeights,
    scale: number[],
    frozen: boolean[]
): boolean {
    let moved = false;
    const index = new Map<FittableWeightKey, number>();
    FITTABLE_WEIGHT_KEYS.forEach((k, i) => index.set(k, i));
    for (let j = 0; j < FIT_BANDS.length; j++) {
        const band = FIT_BANDS[j];
        const ia = index.get(band.a);
        const ib = index.get(band.b);
        if (ia === undefined || ib === undefined) continue;
        const wa = weightValue(w0, band.a) + scale[ia] * u[ia];
        const wb = weightValue(w0, band.b) + scale[ib] * u[ib];
        const d = wa - wb;
        const target = d > band.max ? band.max : d < band.min ? band.min : d;
        if (target === d) continue;
        const ga = frozen[ia] ? 0 : scale[ia];
        const gb = frozen[ib] ? 0 : scale[ib];
        const norm = ga * ga + gb * gb;
        if (norm === 0) continue;
        // `d` moves by `s_a·Δu_a − s_b·Δu_b`, so the shortest correction is
        // along `(s_a, −s_b)` scaled by the overshoot over that gradient's
        // squared norm.
        const t = (d - target) / norm;
        u[ia] -= t * ga;
        u[ib] += t * gb;
        moved = true;
    }
    return moved;
}

/** Every band the returned vector violates, as prose. Empty is the contract. */
function bandViolations(weights: EvalWeights): string[] {
    // One rounding step of slack: the vector is rounded to `ROUND_DECIMALS`
    // AFTER the projection, which can move a difference sitting exactly on a
    // band end by one unit in the last place printed.
    const slack = 2 * 10 ** -ROUND_DECIMALS;
    const out: string[] = [];
    for (let i = 0; i < FIT_BANDS.length; i++) {
        const band = FIT_BANDS[i];
        const d = weightValue(weights, band.a) - weightValue(weights, band.b);
        if (d < band.min - slack || d > band.max + slack) {
            out.push(
                `${band.a} − ${band.b} = ${d} is outside [${band.min}, ${band.max}]`
            );
        }
    }
    return out;
}

/** The scale of one coordinate: what "move this weight by 100%" means. */
function scaleOf(w0: EvalWeights, key: FittableWeightKey): number {
    const v = weightValue(w0, key);
    return v === 0 ? 1 : Math.abs(v);
}

/** `w0` displaced by the relative coordinates `u`, rounded. Pure. */
export function weightsFromCoordinates(
    w0: EvalWeights,
    u: Record<FittableWeightKey, number>
): EvalWeights {
    const latent = { ...w0.latent } as Record<keyof LatentWeights, number>;
    const out = { ...w0 } as Record<string, unknown>;
    const keyList = FITTABLE_WEIGHT_KEYS;
    for (let i = 0; i < keyList.length; i++) {
        const key = keyList[i];
        const value = roundWeight(
            weightValue(w0, key) + scaleOf(w0, key) * u[key]
        );
        if (key.startsWith("latent.")) {
            latent[key.slice("latent.".length) as keyof LatentWeights] = value;
        } else {
            out[key] = value;
        }
    }
    out.latent = latent;
    return out as EvalWeights;
}

/** Whether `pair` is ordered AGAINST its verdict by at least half a won
 *  game: the leaves differ by a terminal reading (`winScore`), not by
 *  material, so no weight the fit moves reaches it. */
export function isTerminalAgainst(pair: EvalPair, w0: EvalWeights): boolean {
    return pair.delta <= -terminalMagnitude(w0);
}

/**
 * Fit the evaluation's weights to the Eval Pairs.
 *
 * PURE and DETERMINISTIC: no clock, no randomness, no iteration over an
 * unordered structure. Identical `pairs`, `w0` and `options` give an
 * identical vector, to the bit — which is what lets a guard re-run it.
 */
export function fitWeights(
    pairs: readonly EvalPair[],
    // REQUIRED, and deliberately not defaulted to `DEFAULT_EVAL_WEIGHTS`. The
    // penalty pulls toward `w0` and the basis is a derivative read at `w0`, so
    // a fit seeded with the last fitted vector regularises toward its own
    // previous answer: repeat it and the weights ratchet one trust region
    // further from anything a human picked, every time, with the
    // reproducibility guard unable to notice. The prior is
    // `FIT_BASE_EVAL_WEIGHTS` and naming it is the caller's job.
    w0: EvalWeights,
    options: WeightFitOptions = {},
    // The generated columns (ADR 0186, Decision 1): one more coordinate per
    // column, pulled toward ZERO rather than toward `w0`. Absent, the fit is
    // the hand-written terms' alone, operation for operation — the committed
    // weights are this call without it (`generatedFit.ts`' header).
    generated?: GeneratedFitInput
): WeightFitResult {
    const opts: ResolvedOptions = {
        margin: options.margin ?? FIT_MARGIN,
        lambda: options.lambda ?? FIT_LAMBDA,
        steps: options.steps ?? FIT_STEPS,
        trustRegion: options.trustRegion ?? FIT_TRUST_REGION,
        numeraire:
            options.numeraire === undefined ? FIT_NUMERAIRE : options.numeraire,
    };
    // Rejected here rather than absorbed: the loss divides by `margin`, so a
    // zero one turns the whole vector into `NaN` — and `NaN` satisfies every
    // comparison the constraint verification below makes, so it would fail
    // OPEN on the one failure mode that poisons every coordinate at once.
    // `bun run fit:weights` takes these as environment knobs, so a typo
    // reaches this function.
    if (!(opts.margin > 0)) {
        throw new Error(`fit margin must be > 0, got ${opts.margin}`);
    }
    if (!(opts.lambda >= 0)) {
        throw new Error(`fit lambda must be >= 0, got ${opts.lambda}`);
    }
    if (!(opts.steps >= 1)) {
        throw new Error(`fit steps must be >= 1, got ${opts.steps}`);
    }
    if (!(opts.trustRegion > 0)) {
        throw new Error(
            `fit trust region must be > 0, got ${opts.trustRegion}`
        );
    }
    const { margin, lambda, steps, trustRegion, numeraire } = opts;
    const genLambda = generated?.lambda ?? GENERATED_FIT_LAMBDA;
    if (generated) {
        if (generated.bases.length !== pairs.length) {
            throw new Error(
                `generated fit: ${generated.bases.length} bases for ${pairs.length} pairs`
            );
        }
        if (!(genLambda >= 0)) {
            throw new Error(
                `generated fit lambda must be >= 0, got ${genLambda}`
            );
        }
    }

    const keys = FITTABLE_WEIGHT_KEYS;
    const scale = keys.map((k) => scaleOf(w0, k));
    // A coordinate is FREE unless it is the numeraire. The numeraire keeps an
    // entry in every array (so indices line up with `FITTABLE_WEIGHT_KEYS`)
    // and is simply never stepped and never projected off zero.
    const frozen = keys.map((k) => k === numeraire);
    const floor = keys.map((k) => signFloorOf(w0, k));

    // `a[p][k] = s_k · basis_k` — the margin points a 100% move of weight k
    // buys on pair p. `base[p] = ĝ(w0) = pair.delta`, which already carries
    // the residual (header, decision 1).
    const a = pairs.map((pair) => keys.map((k, i) => scale[i] * pair.basis[k]));
    const base = pairs.map((pair) => pair.delta);
    // A pair whose gap is a TERMINAL reading against its verdict (one leaf
    // scored as a won or lost game, the other not) holds a residual no
    // material weight can close, and its squared hinge alone outweighs every
    // other pair together: fitted, it drags whatever its basis touches into
    // the trust-region wall. It takes no part in the descent, the curvature
    // or the loss, and stays in `outcomes` (and `violated`), so the report
    // still prints it. A terminal gap FOR the verdict is already satisfied and
    // costs nothing either way.
    const fitted = pairs.map((pair) => !isTerminalAgainst(pair, w0));

    const n = fitted.filter(Boolean).length;
    const u = keys.map(() => 0);

    // The generated block, sparse: the columns some pair loads, and per pair
    // the column indexes and `δ · x_pc` — the margin points a weight of one
    // margin a unit (`v_c = 1`) buys on pair `p`. The pull is to zero, not to
    // `w0`, and there is no box: the correction is exactly linear in its
    // table (`features.ts`), so the trust region's reason does not reach it.
    const gen = generatedBlock(pairs.length, margin, generated);
    const v = gen.columns.map(() => 0);

    // Squared hinge over `n` pairs: ∇²  ≤  (2/n)·Σ_p a_p a_pᵀ/δ² + 2λI, so a
    // step of 1/L descends monotonically. Σ‖a_p‖² is the trace bound — loose
    // by at most the vector's dimension, which costs iterations, never
    // correctness, and iterations are free here.
    //
    // With a generated block, each step is TWO block steps, in order (block
    // coordinate descent): the hand-written block first, by its own bound —
    // the trace of its own rows, the number above, unchanged — and projected
    // as always; then the generated block, from the gradient re-read at the
    // new `u`, by ITS bound, `2λ_gen + 2·Σ‖x_p‖²/(n·δ²)`. Each block's step is
    // `1/L` of that block's own Hessian, so each half-step descends the whole
    // loss and the iterate stays monotone. Without a generated block the
    // second half-step does not exist and every operation is the one the
    // committed weights were fitted by.
    let curvature = 2 * lambda;
    let genCurvature = 2 * genLambda;
    if (n > 0) {
        let trace = 0;
        a.forEach((row, p) => {
            if (fitted[p])
                for (let i = 0; i < row.length; i++) {
                    const v = row[i];
                    trace += v * v;
                }
        });
        curvature += (2 * trace) / (n * margin * margin);
        let genTrace = 0;
        for (let p = 0; p < gen.values.length; p++) {
            if (!fitted[p]) continue;
            const row = gen.values[p];
            for (let i = 0; i < row.length; i++) genTrace += row[i] * row[i];
        }
        genCurvature += (2 * genTrace) / (n * margin * margin);
    }
    const step = curvature > 0 ? 1 / curvature : 0;
    const genStep = genCurvature > 0 ? 1 / genCurvature : 0;

    // `ĝ_p` at the current iterate: the prior's gap, the hand-written block,
    // then the generated one.
    const gapAt = (p: number): number => {
        let g = base[p];
        const row = a[p];
        for (let k = 0; k < keys.length; k++) g += row[k] * u[k];
        const gi = gen.indexes[p];
        const gv = gen.values[p];
        for (let i = 0; i < gi.length; i++) g += gv[i] * v[gi[i]];
        return g;
    };

    const gradient = keys.map(() => 0);
    const genGradient = gen.columns.map(() => 0);
    for (let t = 0; t < steps; t++) {
        for (let k = 0; k < keys.length; k++) gradient[k] = 2 * lambda * u[k];
        for (let p = 0; p < pairs.length; p++) {
            if (!fitted[p]) continue;
            const h = 1 - gapAt(p) / margin;
            if (h <= 0) continue;
            const c = (-2 * h) / (margin * n);
            const row = a[p];
            for (let k = 0; k < keys.length; k++) gradient[k] += c * row[k];
        }
        for (let k = 0; k < keys.length; k++) {
            if (frozen[k]) continue;
            u[k] -= step * gradient[k];
        }
        project(u, w0, scale, frozen, trustRegion, floor);

        if (v.length === 0) continue;
        for (let j = 0; j < v.length; j++)
            genGradient[j] = 2 * genLambda * v[j];
        for (let p = 0; p < pairs.length; p++) {
            if (!fitted[p]) continue;
            const h = 1 - gapAt(p) / margin;
            if (h <= 0) continue;
            const c = (-2 * h) / (margin * n);
            const gi = gen.indexes[p];
            const gv = gen.values[p];
            for (let i = 0; i < gi.length; i++) genGradient[gi[i]] += c * gv[i];
        }
        for (let j = 0; j < v.length; j++) v[j] -= genStep * genGradient[j];
    }

    const coordinates = {} as Record<FittableWeightKey, number>;
    keys.forEach((k, i) => (coordinates[k] = u[i]));
    const weights = weightsFromCoordinates(w0, coordinates);
    // The table in margin points a unit, rounded like every fitted weight.
    const genWeights = v.map((x) => roundWeight(margin * x));
    const genNonFinite = gen.columns.filter(
        (_, j) => !Number.isFinite(genWeights[j])
    );
    // Never a silent pass. A vector outside a constraint is structurally wrong
    // in a way no pair count reports, so the fit refuses to hand one back —
    // and the FINITENESS sweep comes first, because `NaN` satisfies every
    // comparison the other two make. The box is verified rather than assumed
    // for the same reason as the bands: `project` ends on the box, but the two
    // sets are reconciled by alternation, not by an exact joint projection.
    const broken = nonFiniteWeights(weights).concat(
        genNonFinite.map((name) => `generated ${name} is not finite`),
        boxViolations(weights, w0, trustRegion),
        bandViolations(weights)
    );
    if (broken.length > 0) {
        throw new Error(`weight fit broke a constraint: ${broken.join("; ")}`);
    }

    // Everything below is read off the ROUNDED vector, not off `u`: the
    // committed weights are what the engine will run, so the report must
    // describe them and not the pre-rounding iterate.
    const movement: WeightMovement[] = keys.map((key, i) => {
        const before = weightValue(w0, key);
        const after = weightValue(weights, key);
        return { key, before, after, relative: (after - before) / scale[i] };
    });

    // `table` is the generated weights in margin points a unit, by block
    // index; `null` is the zero correction the fit starts from.
    const predictOn = (
        w: EvalWeights,
        p: number,
        table: readonly number[] | null
    ): number => {
        let g = base[p];
        for (let k = 0; k < keys.length; k++) {
            g +=
                (weightValue(w, keys[k]) - weightValue(w0, keys[k])) *
                pairs[p].basis[keys[k]];
        }
        if (table) {
            const gi = gen.indexes[p];
            const gv = gen.values[p];
            for (let i = 0; i < gi.length; i++) {
                g += (gv[i] / margin) * table[gi[i]];
            }
        }
        return g;
    };

    const outcomes: FitPairOutcome[] = pairs.map((pair, p) => {
        const predicted = predictOn(weights, p, genWeights);
        return {
            pair,
            before: base[p],
            predicted,
            satisfiedBefore: base[p] >= margin,
            satisfiedAfter: predicted >= margin,
        };
    });

    const hinge = (g: number): number => {
        const h = 1 - g / margin;
        return h > 0 ? h * h : 0;
    };
    const penalty = (
        w: EvalWeights,
        table: readonly number[] | null
    ): number => {
        let sum = 0;
        for (let k = 0; k < keys.length; k++) {
            const d =
                (weightValue(w, keys[k]) - weightValue(w0, keys[k])) / scale[k];
            sum += d * d;
        }
        let genSum = 0;
        if (table) {
            for (let j = 0; j < table.length; j++) {
                const d = table[j] / margin;
                genSum += d * d;
            }
        }
        return lambda * sum + (table ? genLambda * genSum : 0);
    };
    const lossOf = (
        w: EvalWeights,
        table: readonly number[] | null
    ): number => {
        let sum = 0;
        for (let p = 0; p < pairs.length; p++)
            if (fitted[p]) sum += hinge(predictOn(w, p, table));
        return (n > 0 ? sum / n : 0) + penalty(w, table);
    };

    return {
        weights,
        movement,
        outcomes,
        violated: outcomes.filter((o) => !o.satisfiedAfter),
        terminal: outcomes.filter((_, p) => !fitted[p]),
        contradictions: contradictoryCouples(pairs),
        lossBefore: lossOf(w0, null),
        lossAfter: lossOf(weights, generated ? genWeights : null),
        orderedBefore: outcomes.filter((o) => o.before > 0).length,
        orderedAfter: outcomes.filter((o) => o.predicted > 0).length,
        separatedBefore: outcomes.filter((o) => o.satisfiedBefore).length,
        separatedAfter: outcomes.filter((o) => o.satisfiedAfter).length,
        options: opts,
        ...(generated
            ? {
                  generated: generatedOutcome(
                      gen.columns,
                      genWeights,
                      genLambda
                  ),
              }
            : {}),
    };
}

/** Code-unit order: deterministic, locale-free. */
function byName(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
}

/** A sparse block of extra coordinates over named columns: the union of the
 *  columns `bases` load, in name order, and per pair the column indexes and
 *  `δ · x_pc`. Empty — no columns, an empty row per pair — without `input`. */
function namedBlock(
    pairCount: number,
    margin: number,
    bases: readonly NamedBasis[] | undefined
): { columns: string[]; indexes: number[][]; values: number[][] } {
    if (!bases) {
        const empty = Array.from({ length: pairCount }, () => [] as number[]);
        return { columns: [], indexes: empty, values: empty };
    }
    const names = new Set<string>();
    for (let p = 0; p < bases.length; p++) {
        const row = bases[p];
        for (let i = 0; i < row.length; i++) names.add(row[i][0]);
    }
    const columns = Array.from(names).sort(byName);
    const at = new Map(columns.map((name, j) => [name, j]));
    const indexes: number[][] = [];
    const values: number[][] = [];
    for (let p = 0; p < bases.length; p++) {
        const row = bases[p];
        const idx: number[] = [];
        const val: number[] = [];
        for (let i = 0; i < row.length; i++) {
            const value = row[i][1];
            if (!Number.isFinite(value)) {
                throw new Error(
                    `generated fit: pair ${p}'s "${row[i][0]}" is not finite`
                );
            }
            if (value === 0) continue;
            idx.push(at.get(row[i][0]) as number);
            val.push(margin * value);
        }
        indexes.push(idx);
        values.push(val);
    }
    return { columns, indexes, values };
}

function generatedBlock(
    pairCount: number,
    margin: number,
    generated: GeneratedFitInput | undefined
) {
    return namedBlock(pairCount, margin, generated?.bases);
}

/** Named weights, largest `|weight|` first, ties by name, zeros dropped. */
function movedColumns(
    columns: readonly string[],
    weights: readonly number[]
): GeneratedColumnWeight[] {
    const out: GeneratedColumnWeight[] = [];
    for (let j = 0; j < columns.length; j++) {
        // `+ 0` folds a negative zero, so a column that rounded to nothing
        // reads as nothing.
        const weight = weights[j] + 0;
        if (weight !== 0) out.push({ name: columns[j], weight });
    }
    return out.sort(
        (a, b) =>
            Math.abs(b.weight) - Math.abs(a.weight) || byName(a.name, b.name)
    );
}

function generatedOutcome(
    columns: readonly string[],
    weights: readonly number[],
    lambda: number
): GeneratedFitOutcome {
    const moved = movedColumns(columns, weights);
    const table: Record<string, number> = {};
    const byNameOrder = moved.slice().sort((a, b) => byName(a.name, b.name));
    for (let i = 0; i < byNameOrder.length; i++) {
        table[byNameOrder[i].name] = byNameOrder[i].weight;
    }
    return {
        lambda,
        columns,
        table: Object.freeze(table),
        moved,
        zero: columns.length - moved.length,
    };
}

// ── THE CARD RESIDUAL PASS (ADR 0186, Decision 4) ─────────────────────────
//
// A separate, OPTIONAL pass after the fit: every weight the fit returned —
// hand-written and generated — is held where it landed, and one correction
// per Card Residual unit (`features.ts`) is fitted over what the fit left
// unsatisfied, by the same squared hinge, the same fixed steps, a much
// stronger pull to zero and a hard cap. Its output is a REPORT: which cards
// earn a residual and how large. Nothing reads it back — not the Evaluation,
// not the next fit — because a large residual is a finding for a column (a
// mechanic no column reads), never a correction to ship.

export type CardResidualOptions = {
    /** Default `CARD_RESIDUAL_LAMBDA`. */
    lambda?: number;
    /** Default `CARD_RESIDUAL_CAP`, margin points a unit. */
    cap?: number;
};

/** One card unit's residual, in margin points a unit. */
export type CardResidual = {
    name: string;
    residual: number;
    /** The cap bound it: the data asked for more than the hatch may give. */
    atCap: boolean;
};

export type CardResidualReport = {
    lambda: number;
    cap: number;
    /** Every unit some fitted pair loads. */
    units: number;
    /** The units that earned a non-zero residual, largest `|residual|`
     *  first. */
    residuals: readonly CardResidual[];
    /** Pairs the residuals carry over the margin that the fit had left
     *  under it — the positions a missing mechanic is costing. */
    newlySatisfied: readonly FitPairOutcome[];
};

/**
 * Fit the Card Residuals over `fit`'s outcomes and report them. `bases` is one
 * Card Residual basis per pair, in `fit.outcomes` order
 * (`pairGeneratedBases(…, { cards: true })`). `w0` is the prior `fit` was run
 * from: a pair it held out as a terminal gap stays out here too.
 */
export function fitCardResiduals(
    fit: WeightFitResult,
    w0: EvalWeights,
    bases: readonly NamedBasis[],
    options: CardResidualOptions = {}
): CardResidualReport {
    const lambda = options.lambda ?? CARD_RESIDUAL_LAMBDA;
    const cap = options.cap ?? CARD_RESIDUAL_CAP;
    const { margin, steps } = fit.options;
    if (!(lambda >= 0)) {
        throw new Error(`card residual lambda must be >= 0, got ${lambda}`);
    }
    if (!(cap >= 0)) {
        throw new Error(`card residual cap must be >= 0, got ${cap}`);
    }
    if (bases.length !== fit.outcomes.length) {
        throw new Error(
            `card residual: ${bases.length} bases for ${fit.outcomes.length} pairs`
        );
    }
    const outcomes = fit.outcomes;
    const block = namedBlock(outcomes.length, margin, bases);
    const fitted = outcomes.map((o) => !isTerminalAgainst(o.pair, w0));
    const n = fitted.filter(Boolean).length;
    const base = outcomes.map((o) => o.predicted);
    const r = block.columns.map(() => 0);
    const bound = cap / margin;

    let trace = 0;
    for (let p = 0; p < block.values.length; p++) {
        if (!fitted[p]) continue;
        const row = block.values[p];
        for (let i = 0; i < row.length; i++) trace += row[i] * row[i];
    }
    const curvature =
        2 * lambda + (n > 0 ? (2 * trace) / (n * margin * margin) : 0);
    const step = curvature > 0 ? 1 / curvature : 0;
    const gradient = block.columns.map(() => 0);
    for (let t = 0; t < steps; t++) {
        for (let j = 0; j < r.length; j++) gradient[j] = 2 * lambda * r[j];
        for (let p = 0; p < outcomes.length; p++) {
            if (!fitted[p]) continue;
            let g = base[p];
            const gi = block.indexes[p];
            const gv = block.values[p];
            for (let i = 0; i < gi.length; i++) g += gv[i] * r[gi[i]];
            const h = 1 - g / margin;
            if (h <= 0) continue;
            const c = (-2 * h) / (margin * n);
            for (let i = 0; i < gi.length; i++) gradient[gi[i]] += c * gv[i];
        }
        // The box is the cap, and a box projection is exact: the descent
        // keeps its monotonicity.
        for (let j = 0; j < r.length; j++) {
            let x = r[j] - step * gradient[j];
            if (x > bound) x = bound;
            if (x < -bound) x = -bound;
            r[j] = x;
        }
    }

    const residualWeights = r.map((x) => roundWeight(margin * x));
    const moved = movedColumns(block.columns, residualWeights);
    const newlySatisfied: FitPairOutcome[] = [];
    for (let p = 0; p < outcomes.length; p++) {
        if (!fitted[p] || outcomes[p].satisfiedAfter) continue;
        let g = base[p];
        const gi = block.indexes[p];
        const gv = block.values[p];
        for (let i = 0; i < gi.length; i++) {
            g += (gv[i] / margin) * residualWeights[gi[i]];
        }
        if (g >= margin) newlySatisfied.push(outcomes[p]);
    }
    return {
        lambda,
        cap,
        units: block.columns.length,
        residuals: moved.map((m) => ({
            name: m.name,
            residual: m.weight,
            atCap: Math.abs(m.weight) >= cap - 2 * 10 ** -ROUND_DECIMALS,
        })),
        newlySatisfied,
    };
}

/** The vector, as the `DEFAULT_EVAL_WEIGHTS` literal a human commits. Only
 *  the fittable keys are printed — everything else in the vector is unchanged
 *  by construction, and printing it would invite a paste that silently
 *  overwrites a search constant with a stale copy. */
export function formatFittedWeights(result: WeightFitResult): string {
    const lines: string[] = [];
    const mList = result.movement;
    for (let i = 0; i < mList.length; i++) {
        const m = mList[i];
        if (m.key.startsWith("latent.")) continue;
        lines.push(`    ${m.key}: ${m.after},`);
    }
    lines.push("    latent: Object.freeze({");
    const mList2 = result.movement;
    for (let i = 0; i < mList2.length; i++) {
        const m = mList2[i];
        if (!m.key.startsWith("latent.")) continue;
        lines.push(`        ${m.key.slice("latent.".length)}: ${m.after},`);
    }
    lines.push("    }),");
    return lines.join("\n");
}

function signed(v: number, digits = 2): string {
    return `${v >= 0 ? "+" : ""}${v.toFixed(digits)}`;
}

/** The human report: what moved, what the fit bought, what it could not. */
export function formatWeightFitReport(
    result: WeightFitResult,
    pairsCount: number
): string {
    const { options: o } = result;
    const out: string[] = [];
    out.push(
        `== Weight Fit (issue #3401) — ${pairsCount} pairs, δ=${o.margin}, λ=${o.lambda}, trust=±${o.trustRegion}, ${o.steps} steps, numeraire ${o.numeraire ?? "none"}`
    );
    out.push(
        `  loss                   : ${result.lossBefore.toFixed(4)} → ${result.lossAfter.toFixed(4)}`
    );
    out.push(
        `  pairs ordered (Δ > 0)  : ${result.orderedBefore} → ${result.orderedAfter}`
    );
    out.push(
        `  pairs separated (≥ δ)  : ${result.separatedBefore} → ${result.separatedAfter}`
    );
    out.push(`  contradictory pairs    : ${result.contradictions.length}`);
    out.push(`  terminal, not fitted   : ${result.terminal.length}`);

    out.push(`\n== weight movement (relative, ordered by size)`);
    const moved = result.movement
        .filter((m) => m.relative !== 0)
        .sort((a, b) => Math.abs(b.relative) - Math.abs(a.relative));
    if (moved.length === 0) out.push("  (nothing moved)");
    for (let i = 0; i < moved.length; i++) {
        const m = moved[i];
        const wall =
            Math.abs(m.relative) >= o.trustRegion - 1e-9
                ? "  ← trust-region wall"
                : "";
        out.push(
            `  ${m.key.padEnd(26)} ${m.before} → ${m.after}   (${signed(100 * m.relative, 1)}%)${wall}`
        );
    }
    const still = result.movement.filter((m) => m.relative === 0);
    out.push(
        `  unmoved (${still.length}): ${still.map((m) => m.key).join(", ") || "—"}`
    );

    const gained = result.outcomes.filter(
        (x) => !x.satisfiedBefore && x.satisfiedAfter
    );
    const lost = result.outcomes.filter(
        (x) => x.satisfiedBefore && !x.satisfiedAfter
    );
    out.push(
        `\n== pairs the fit BOUGHT (${gained.length}) / gave up (${lost.length})`
    );
    for (let i = 0; i < gained.length; i++) {
        const g = gained[i];
        out.push(
            `  + ${g.pair.verdictId}\n      want  ${g.pair.right.description}\n      over  ${g.pair.other.description}\n      Δ ${g.before.toFixed(1)} → ${g.predicted.toFixed(1)}`
        );
    }
    for (let i = 0; i < lost.length; i++) {
        const l = lost[i];
        out.push(
            `  − ${l.pair.verdictId}\n      want  ${l.pair.right.description}\n      over  ${l.pair.other.description}\n      Δ ${l.before.toFixed(1)} → ${l.predicted.toFixed(1)}`
        );
    }

    out.push(
        `\n== pairs STILL under the margin (${result.violated.length}) — a missing term, a wrong verdict, or a residual no weight reaches`
    );
    const vList = result.violated;
    for (let i = 0; i < vList.length; i++) {
        const v = vList[i];
        out.push(
            `  ${v.pair.verdictId}\n      want  ${v.pair.right.description}\n      over  ${v.pair.other.description}\n      Δ ${v.before.toFixed(1)} → ${v.predicted.toFixed(1)}`
        );
    }
    return out.join("\n");
}

// ── MINIMAL PAIR SECTION (ADR 0148, issue #4794) ──────────────────────────
//
// A Conditional Verdict is half an argument until its right-hand half exists
// (`minimalPair.ts`). The fit and its report already read the two halves as
// independent Eval Pairs — correctly, since each is its own constraint — but
// a HUMAN reading the report wants the argument, not its two loose pieces:
// did the fit learn "not now" as a real conditional, or only as "never" (the
// anchor alone satisfied) or only as "always" (the half alone satisfied)?
//
// THE BAR IS THE REPORT'S ORDERING BAR, NOT THE FIT'S MARGIN. `pairs` is
// meant to be a re-derived `VerdictReport`'s real `pairs` — engine-real
// deltas, exactly what `violated`/`satisfied` there are scored on
// (`SATISFIED_EPS`, strictly positive). Scoring the SAME numbers against
// `FIT_MARGIN` instead would read a pair the promotion's own headline calls
// "satisfied" as a Minimal Pair failure, contradicting the report two lines
// above it. `FIT_MARGIN` is a target for the FIT to reach, not the bar a
// human reads a decided position on.
//
// A HALF ABSENT FROM `pairs` IS NOT UNSATISFIED — it is `"not-fitted"`. The
// clearest case is a TIMING pair (`evalPairs.ts`, issue #4764): the fit never
// scores "pass" against a deferrable action at all, so BOTH halves of a
// step-Discriminant pair built on that shape are absent from `pairs` by
// construction — which is exactly ADR 0148's own worked example, the instant
// in main phase against the instant at the opponent's end step. Reading that
// absence as "unsatisfied" would flag it "NEITHER half satisfied — a look at
// the board" for a pair the fit was never asked about; the search checks it
// instead (`formatTimingSection`). A rebuild error is the other source of
// absence, and deserves the same reading: the fit said nothing, not "no".

/** A half's reading against whichever pairs the caller handed in.
 *  `not-fitted` — the half yielded NO pair in that set at all (a timing pair,
 *  a rebuild error, or simply a verdict the caller never fitted) — is kept
 *  apart from `unsatisfied` on purpose: see the header. */
export type MinimalPairHalfOutcome = "satisfied" | "unsatisfied" | "not-fitted";

/** One complete Minimal Pair, read against the fit as a UNIT. */
export type MinimalPairFitOutcome = {
    anchorId: string;
    halfId: string;
    discriminant: Discriminant;
    anchor: MinimalPairHalfOutcome;
    half: MinimalPairHalfOutcome;
};

/** Every verdict id named in `pairs`, `"satisfied"` only when EVERY pair it
 *  yielded clears `SATISFIED_EPS` — the same AND `VerdictRow.ok` applies,
 *  read per verdict rather than per row. A verdict absent from `pairs`
 *  altogether has no entry here; `minimalPairFitOutcomes` reads that as
 *  `"not-fitted"` rather than defaulting it either way. */
function verdictOutcomes(
    pairs: readonly Pick<EvalPair, "verdictId" | "delta">[]
): Map<string, MinimalPairHalfOutcome> {
    const out = new Map<string, MinimalPairHalfOutcome>();
    for (let i = 0; i < pairs.length; i++) {
        const pair = pairs[i];
        const ok = pair.delta > SATISFIED_EPS;
        const prev = out.get(pair.verdictId);
        out.set(
            pair.verdictId,
            prev === "unsatisfied" || !ok ? "unsatisfied" : "satisfied"
        );
    }
    return out;
}

/**
 * Every complete Minimal Pair among `verdicts`, with both halves' outcome
 * against `pairs` (a re-derived `VerdictReport`'s real `pairs`, or any set
 * carrying `verdictId` + `delta` on the SAME ordering bar). `verdicts` is
 * used only to find the pairs and read their Discriminant — it need not be
 * the exact set `pairs` was built from.
 */
export function minimalPairFitOutcomes(
    verdicts: readonly Verdict[],
    pairs: readonly Pick<EvalPair, "verdictId" | "delta">[],
    testPositions: ReadonlySet<string>
): MinimalPairFitOutcome[] {
    const outcomeOf = verdictOutcomes(pairs);
    // Standings speak CONTENT hashes (`verdictIdOf` — a half's link names its
    // anchor by hash), while `pairs` and the rows speak `verdict.id`; the two
    // coincide for a stored or authored verdict and differ for a registry one
    // (`registry:<label>`), so map back at the edge (issue #4796 review).
    const hashes = verdicts.map(verdictIdOf);
    const idByHash = new Map(verdicts.map((v, i) => [hashes[i], v.id]));
    const refusals = pairSplitRefusals(verdicts, testPositions);
    const standings = minimalPairStandings(
        verdicts.map((v, i) => ({
            verdictId: hashes[i],
            judgement: v,
            stored: v.source === "store",
            splitRefusal: refusals.get(hashes[i]),
        }))
    );
    const out: MinimalPairFitOutcome[] = [];
    for (let i = 0; i < verdicts.length; i++) {
        const verdict = verdicts[i];
        const standing = standings.get(hashes[i]);
        if (standing?.kind !== "paired" || standing.role !== "anchor") continue;
        // `minimalPairStandings` reaches "paired"/"anchor" from exactly one
        // branch, a conditional classification — the throw names the
        // invariant rather than silently reading a wrong Discriminant.
        if (verdict.classification?.kind !== "conditional") {
            throw new Error(
                `${verdict.id}: a paired anchor with no conditional classification — minimalPairStandings invariant broken`
            );
        }
        const discriminant = verdict.classification.discriminant;
        const partnerHashList = standing.partnerIds;
        for (let j = 0; j < partnerHashList.length; j++) {
            const partnerHash = partnerHashList[j];
            const halfId = idByHash.get(partnerHash) ?? partnerHash;
            out.push({
                anchorId: verdict.id,
                halfId,
                discriminant,
                anchor: outcomeOf.get(verdict.id) ?? "not-fitted",
                half: outcomeOf.get(halfId) ?? "not-fitted",
            });
        }
    }
    return out;
}

/** How one Minimal Pair reads, over the three shapes a report cares about —
 *  `"not-fitted"` first, so a pair with one satisfied half and one the fit
 *  never saw is never miscounted as "one satisfied". */
function pairShapeOf(
    p: MinimalPairFitOutcome
): "both" | "one" | "neither" | "not-fitted" {
    if (p.anchor === "not-fitted" || p.half === "not-fitted") {
        return "not-fitted";
    }
    if (p.anchor === "satisfied" && p.half === "satisfied") return "both";
    if (p.anchor === "satisfied" || p.half === "satisfied") return "one";
    return "neither";
}

export type MinimalPairTally = {
    both: number;
    one: number;
    neither: number;
    notFitted: number;
};

/** The headline counts alone — shared by `formatMinimalPairSection` and the
 *  Promotion report's own summary line, so the two can never disagree about
 *  which pair is which (issue #4794 review). */
export function minimalPairTally(
    pairs: readonly MinimalPairFitOutcome[]
): MinimalPairTally {
    const tally: MinimalPairTally = {
        both: 0,
        one: 0,
        neither: 0,
        notFitted: 0,
    };
    for (let i = 0; i < pairs.length; i++) {
        const p = pairs[i];
        const shape = pairShapeOf(p);
        if (shape === "both") tally.both++;
        else if (shape === "one") tally.one++;
        else if (shape === "neither") tally.neither++;
        else tally.notFitted++;
    }
    return tally;
}

/** The Minimal Pair section (ADR 0148, issue #4794): each complete pair read
 *  as ONE unit — both halves satisfied, one, neither, or not fitted at all —
 *  instead of two loose Eval Pairs. One satisfied means the fit settled the
 *  argument on "always" or "never": the line names the Discriminant no
 *  Evaluation term reads. Unsatisfied pairs (one half or neither, EXCLUDING
 *  the not-fitted ones — the fit never weighed in on those) are counted by
 *  Discriminant kind, and `other` phrases are listed verbatim with their
 *  counts — a recurring phrase names the kind the closed list is missing. A
 *  pair with NEITHER half satisfied is flagged on its own: the fit bought
 *  nothing on either side, which is as often a badly written pair as a
 *  missing term (ADR 0148, PRD #4792 user story 21). */
export function formatMinimalPairSection(
    pairs: readonly MinimalPairFitOutcome[]
): string {
    const tally = minimalPairTally(pairs);
    const one = pairs.filter((p) => pairShapeOf(p) === "one");
    const none = pairs.filter((p) => pairShapeOf(p) === "neither");
    const notFitted = pairs.filter((p) => pairShapeOf(p) === "not-fitted");
    const unsatisfied = one.concat(none);

    const out: string[] = [
        `== Minimal Pairs (${pairs.length}) — both halves satisfied / one / neither / not fitted (ADR 0148)`,
        `  both satisfied         : ${tally.both}`,
        `  one satisfied          : ${tally.one}`,
        `  neither satisfied      : ${tally.neither}`,
        `  not fitted             : ${tally.notFitted} (a timing pair or a rebuild error — checked by the search, not the fit)`,
    ];

    if (one.length > 0) {
        out.push(
            `\n== Minimal Pairs with ONE half satisfied (${one.length}) — the fit settled "always" or "never"`
        );
        for (let i = 0; i < one.length; i++) {
            const p = one[i];
            const unsatisfiedSide =
                p.anchor === "satisfied" ? "half" : "anchor";
            out.push(
                `  ${p.anchorId} / ${p.halfId}  (${unsatisfiedSide} unsatisfied)\n` +
                    `      Discriminant no term reads: ${p.discriminant.kind}: ${p.discriminant.detail}`
            );
        }
    }

    const byKind = new Map<string, number>();
    for (let i = 0; i < unsatisfied.length; i++) {
        const p = unsatisfied[i];
        byKind.set(
            p.discriminant.kind,
            (byKind.get(p.discriminant.kind) ?? 0) + 1
        );
    }
    out.push(
        `\n== unsatisfied Minimal Pairs by Discriminant kind (${unsatisfied.length})`
    );
    if (unsatisfied.length === 0) out.push("  (none)");
    const kindList = DISCRIMINANT_KINDS;
    for (let i = 0; i < kindList.length; i++) {
        const kind = kindList[i];
        const n = byKind.get(kind) ?? 0;
        if (n > 0) out.push(`  ${kind.padEnd(10)} ${n}`);
    }

    const otherPairs = unsatisfied.filter(
        (p) => p.discriminant.kind === "other"
    );
    if (otherPairs.length > 0) {
        const byDetail = new Map<string, number>();
        for (let i = 0; i < otherPairs.length; i++) {
            const p = otherPairs[i];
            byDetail.set(
                p.discriminant.detail,
                (byDetail.get(p.discriminant.detail) ?? 0) + 1
            );
        }
        out.push(`\n== "other" Discriminant phrases, verbatim`);
        byDetail.forEach((n, detail) => {
            out.push(`  ${n}x  ${detail}`);
        });
    }

    if (none.length > 0) {
        out.push(
            `\n== Minimal Pairs with NEITHER half satisfied (${none.length}) — a look at the board, not a missing term`
        );
        for (let i = 0; i < none.length; i++) {
            const p = none[i];
            out.push(
                `  ${p.anchorId} / ${p.halfId}\n      Discriminant: ${p.discriminant.kind}: ${p.discriminant.detail}`
            );
        }
    }

    if (notFitted.length > 0) {
        out.push(
            `\n== Minimal Pairs NOT FITTED (${notFitted.length}) — a timing pair or a rebuild error; the search checks these, never the fit`
        );
        for (let i = 0; i < notFitted.length; i++) {
            const p = notFitted[i];
            out.push(
                `  ${p.anchorId} / ${p.halfId}  (anchor ${p.anchor}, half ${p.half})\n      Discriminant: ${p.discriminant.kind}: ${p.discriminant.detail}`
            );
        }
    }

    return out.join("\n");
}
