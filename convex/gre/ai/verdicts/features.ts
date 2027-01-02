// The feature vector of ONE candidate move (issue #3400, PRD #3397, ADR 0124 §3).
//
// ADR 0124 states the Eval Pair constraint as `w · (x(right) − x(other)) ≥ δ`
// over "the unweighted term vector `x` read from the 1-ply settled state
// (`policyValue`'s probe)". Two things follow, and this module produces both.
//
// WHAT `x` HAS TO BE. For `w · x` to be the number the decider orders on, `x`
// must be the UNIT COUNTS and `w` the prices — not the products. The
// evaluator does not expose unit counts: `EvalTerms` carries weighted
// contributions (`life * lifeWeight`), the `hand` term is a sum of per-card
// latent values that mixes all twelve feature-basis dimensions, and
// `graveyardReach` mixes them again behind a fraction. Picking them apart by
// hand would mean a second copy of the evaluator's arithmetic, drifting from
// it the first time a term grew a clause.
//
// So it is read the only way that cannot drift from the evaluator: as a
// DERIVATIVE of the evaluator itself,
//
//     x_k  =  ∂ policyValue / ∂ w_k    (at the current vector w₀)
//
// obtained by scoring the SAME settled state under a weight vector with `w_k`
// nudged — no re-resolution, no second valuation authority, nothing to keep in
// sync. `policyValueOfSettled` (search.ts) is what makes that affordable: the
// probe runs once, the scoring runs once per fittable weight.
//
// WHAT `x_k` IS, EXACTLY — and what it is NOT. It is the TOTAL sensitivity of
// the policy value to `w_k`, which for most terms IS the unit count (`life`
// really is `lifeWeight × life`). It is NOT a unit count wherever a term
// weight reaches the position through a second, weight-dependent factor, and
// the flagship position of this module is one such place: `latentBoardFor`
// prices a removal spell in hand as
//
//     latent.boardRemoval × realisedLoss(best victim) / representativeVictimLoss(w)
//
// and BOTH sides of that ratio are built from `permanentWeight` / `manaWeight`
// (`evaluate.ts`'s `permanentRealisedValue`, `ai/latentBoard.ts`). The hand
// term is therefore a PRODUCT of two fittable weights, `policyValue` is NOT
// linear in each of them, and on the Stone Rain board the `pass` candidate
// reads `permanentWeight` 0.834 and `manaWeight` 0.925 — fractional, because
// they are sensitivities and not counts.
//
// The consequence for the Weight Fit (issue #3401), stated here so it is not
// discovered there: `Σ w·x + residual` reproduces `policyValue` EXACTLY at w₀
// and to FIRST ORDER away from it, with a residual that is itself weight-
// dependent through that product. Measured on the Stone Rain position, moving
// `permanentWeight` by 50% (5 → 7.5) the decomposition predicts 53.8074 against
// an actual 53.7778 — 0.03 margin points, 0.055%. That is small enough for a
// regularised, small-step fit and large enough that an unbounded one must not
// trust it; the fit owes a trust region, not a pretence of linearity.
//
// TWO MORE PLACES THE DERIVATIVE READS ZERO where value is nonetheless moving,
// both of them clamps rather than curves:
//   * a hand card whose script value falls back to the `base + MV` floor, or is
//     cut by `MAX_LATENT_SCRIPT_VALUE` (`cardValue.ts`), moves its `hand` term
//     with EVERY `latent.*` component reading zero — measured at 33 of the 160
//     must-tier pairs. The units are real; no fittable weight scales them.
//   * a creature's hand worth read by id alone with no vector
//     (`cardValueById`: the resolution-choice pricing) runs at the committed
//     `latentCreatureDiscount`, not the bumped one; the hand term, a bounce's
//     returned worth and the graveyard-reach term read the vector's (issues
//     #4882, #5012).
// The step is one-sided (forward), so a card sitting exactly on a clamp reads
// the slope of the side it is nudged into. A pair that moves `terms` while
// `basis` is silent is NOT evidence of a missing evaluation term — it is
// evidence of a term no WEIGHT reaches, which is why the report's blindness
// test (`report.ts`) demands both be zero.
//
// AND ONE THING THAT IS DELIBERATELY NOT DIFFERENTIATED. The settled state is
// produced once, at w₀, and reused for every bump. `settleStackForBreakdown`
// picks its branch BY the weights, so on a position with a suspended
// resolution this is `∂/∂w` of `policyValueOfSettled(probe(w₀), w)`, not of
// `policyValue(w)`. Freezing the branch is the point: a branch that flips
// mid-difference is a kink, and a decomposition taken across one describes
// neither side.
//
// WHAT IS LEFT OVER. Not every margin point is scaled by a fittable weight: a
// creature's Forge body value, a hand card's clamped floor, the Danger Clock,
// and a terminal win/loss magnitude are all weight-independent at w₀. That
// part is the `residual`, kept EXPLICIT rather than folded away, so
//
//     policyValue  ===  Σ w_k · basis_k  +  residual
//
// holds at w₀ by construction — and, because it holds BY CONSTRUCTION, the
// identity is worthless as a test of the basis. What is worth testing is the
// property the fit actually needs: that the same decomposition PREDICTS the
// policy value at a DIFFERENT weight vector. `verdicts.bot.test.ts` asserts
// that, on a real position, with the bound measured above.
//
// The per-`EvalTerms` breakdown is carried ALONGSIDE, in margin points, purely
// because it is what a human reads: "the right move loses the hand term and
// gains the opponent's land loss" is a sentence about `terms`, not about
// `basis`. The report prints `terms`; the fit consumes `basis`.

import { tryGetDefinition } from "../../../cards/registry";
import type { EvalTerms } from "../../evaluate";
import { evaluateBreakdown } from "../../evaluate";
import type { GameState } from "../../state";
import { policyValueOfSettled } from "../../search";
import {
    DEFAULT_EVAL_WEIGHTS,
    type EvalWeights,
    type LatentWeights,
} from "../evalWeights";
import { FEATURE_BASIS } from "../featureBasis";
import { generatedColumns } from "../generatedVector/columns";
import type { GeneratedWeights } from "../generatedVector/committedWeights";
import { sideOfColumns } from "../generatedVector/correction";
import { generatedVector } from "../generatedVector/generate";

/** Every `EvalTerms` key, as a value. A `Record<keyof EvalTerms, true>` rather
 *  than a hand-typed array so `tsc` reds when a new term ships without a row
 *  here — the same discipline `src/lib/ai/eval-term-labels.ts` uses. */
const EVAL_TERM_PRESENCE: Record<keyof EvalTerms, true> = {
    life: true,
    hand: true,
    creatures: true,
    permanents: true,
    mana: true,
    finiteManaUses: true,
    manaDevelopment: true,
    colorCoverage: true,
    flexibility: true,
    combatReserve: true,
    landTempo: true,
    library: true,
    poison: true,
    energy: true,
    graveyard: true,
    graveyardReach: true,
    manaSet: true,
    generated: true,
};

export const EVAL_TERM_KEYS = Object.keys(
    EVAL_TERM_PRESENCE
) as (keyof EvalTerms)[];

/**
 * The `EvalWeights` scalars the leaf evaluation's margin is LINEAR in, and
 * that a weight fit is allowed to move (ADR 0124 §3: "the evaluation's term
 * weights and the new latent-dimension weights; never the search's
 * constants").
 *
 * Deliberately absent, and why:
 *   - `winScore` — the dominating terminal magnitude, a structural ordering
 *     guarantee rather than a preference (ADR 0018). Fitting it would let a
 *     verdict make losing preferable to a creature.
 *   - `flexCardCap`, `graveyardEngineCap`, `graveyardReachCap`,
 *     `deckingHorizon`, `poisonHorizon` — counts and thresholds, not prices. The margin is
 *     piecewise-constant in them, so a derivative reads zero and means
 *     nothing.
 *   - `sourceBreadthWeight`, `sourceDualPurposeWeight` — `evaluateAutoTapPosition`
 *     only; they never reach the bot's own move search (`evaluate.ts`).
 *   - `blockCautionFraction` — REACHABLE by the 1-ply policy (`evaluate.ts`'s
 *     `cautiousBlockPenalty`, folded in by `declaredBlockDelta` on any
 *     position with a confirmed block) and arithmetically the same SHAPE as
 *     every fittable weight: a scalar times a magnitude in margin points. It
 *     is held out anyway, and the reason is about the CORPUS, not the shape.
 *
 *     It is not the price of a quantity; it is the EXPECTATION of one over the
 *     attacker's unseen hand — "a fraction of the worst-case trick swing…the
 *     discount is the EXPECTED cost of an over-committed block against a
 *     loaded attacker, not a certainty" (`evaluate.ts`). Every Eval Pair is
 *     one fully-specified world: the verdict's author saw a board, and the
 *     rebuilt position hands `castableHeldInteraction` a single determinized
 *     hand. Fitting the hedge's magnitude on that is fitting a mean to one
 *     draw, and a corpus of single worlds is a biased sample of the
 *     distribution the hedge integrates over. ADR 0124 draws the same line in
 *     its consequences: "what the fit cannot do: invent a term, see past one
 *     ply, or resolve hidden information. Timing and bluff stay where the
 *     search and the (frozen) root rules are."
 *
 *     Measured, when it was in: the registry corpus pulled it down 20.7% and
 *     flipped the discriminating pair in `blockDeltaLens.bot.test.ts` — the
 *     bot stopped declining a block against a deck that MUST be holding Giant
 *     Growth (issue #3401). That is the symptom that sent us looking; the
 *     sampling argument is why it stays out.
 *   - every search-side constant (`ucbC`, the rollout knobs, the reward
 *     banding, `visitTol`, `outcomeEps`, `saturationPriorC`, `extraTurnValue`,
 *     `misdirectionWeight`, `blockWorldSamples`) — out of scope by ADR.
 * Anything absent still shows up: it lands in `residual`, which the
 * reconstruction identity keeps honest.
 */
const FITTABLE_TERM_WEIGHTS = [
    "lifeWeight",
    "permanentWeight",
    "manaWeight",
    "tappedManaWeight",
    "finiteManaUseWeight",
    "manaDevWeight",
    "colorCoverageWeight",
    "flexWeight",
    // Issue #8701 — the two tactical units the 1-ply policy reads.
    "combatReserveWeight",
    "landTempoWeight",
    "deckingWeight",
    "poisonWeight",
    // Issue #9694 — the held energy counter's price.
    "energyWeight",
    "graveyardEngineWeight",
    "graveyardEngineFraction",
    "graveyardReachFraction",
    "recoverableSweepFraction",
    "heldDifferentialFraction",
    "latentCreatureDiscount",
    "latentFlashCreatureDiscount",
    // Issue #5154 — the restriction-share units.
    "cannotAttackShare",
    "cannotBlockShare",
    // Issue #5363 — the cost-modifier mana-economy unit.
    "costTaxWeight",
    // The tax's deck face: the expected tax on the next draw.
    "costTaxLibraryWeight",
    // The hand's deployment delay: the share a card keeps per turn it queues.
    // Last (with the lone decay after it), so the robustness audit's per-key
    // jitter signs keep their keys.
    "deploymentDelayDecay",
    // Issue #11473 — the lone wait's decay: the share a card keeps per turn
    // its base needs to cast it on its own.
    "deploymentLoneDecay",
    // A board-conditional mana source's shortfall: its unit, and the share it
    // keeps per zone move its missing pieces are away. Appended, so the
    // robustness audit's per-key jitter signs keep their keys.
    "manaSetWeight",
    "manaSetDecay",
] as const;

export type FittableTermWeight = (typeof FITTABLE_TERM_WEIGHTS)[number];
/** A latent feature-basis price, addressed as `latent.<dimension>` — plus the
 *  one non-dimension member of the record, the per-turn trigger multiplier
 *  `latent.recurrence` (issue #5151). */
export type FittableLatentWeight = `latent.${keyof LatentWeights}`;
export type FittableWeightKey = FittableTermWeight | FittableLatentWeight;

/** Every fittable weight, term weights first then the twelve latent
 *  dimensions and the recurrence multiplier — a stable order, so a printed
 *  vector is diffable. */
export const FITTABLE_WEIGHT_KEYS: readonly FittableWeightKey[] = [
    ...FITTABLE_TERM_WEIGHTS,
    ...FEATURE_BASIS.map((f): FittableLatentWeight => `latent.${f}`),
    "latent.recurrence",
];

/** The value a fittable key currently holds in `weights`. */
export function weightValue(
    weights: EvalWeights,
    key: FittableWeightKey
): number {
    if (key.startsWith("latent.")) {
        return weights.latent[
            key.slice("latent.".length) as keyof LatentWeights
        ];
    }
    return weights[key as FittableTermWeight];
}

/** `weights` with exactly one fittable key changed. */
export function withWeight(
    weights: EvalWeights,
    key: FittableWeightKey,
    value: number
): EvalWeights {
    if (key.startsWith("latent.")) {
        const dim = key.slice("latent.".length) as keyof LatentWeights;
        return { ...weights, latent: { ...weights.latent, [dim]: value } };
    }
    return { ...weights, [key]: value };
}

/** The nudge used to read `∂ policyValue / ∂ w_k`.
 *
 *  A RELATIVE power-of-two step (2^-10 of the weight) so `w + h` is exact in
 *  binary and the subtraction loses no significant digits — at the ~1e6
 *  magnitude a terminal position reaches, a naive decimal step would be eaten
 *  by float64 rounding. A zero weight gets the absolute fallback, since a
 *  relative step off zero is zero. */
const STEP_SCALE = 2 ** -10;
function stepFor(w: number): number {
    return w === 0 ? STEP_SCALE : Math.abs(w) * STEP_SCALE;
}

/** One candidate's features, read off the 1-ply settled state. */
export type FeatureVector = {
    /** The evaluation's per-term breakdown, SELF MINUS OPPONENT, in margin
     *  points. Human-readable; what the report prints. */
    terms: Record<keyof EvalTerms, number>;
    /** One entry per fittable weight: `∂ policyValue / ∂ wₖ` at the current
     *  vector — the `x` of ADR 0124 §3's `w · x`. A unit count wherever the
     *  weight enters linearly, a sensitivity where it does not (see the
     *  header's `latentBoardFor` product). */
    basis: Record<FittableWeightKey, number>;
    /** `policyValue − Σ wₖ·xₖ`: the margin points no fittable weight scales at
     *  this vector. Itself weight-dependent through the header's product, so a
     *  fit must treat it as a first-order constant inside a trust region, not
     *  as a fixed offset. */
    residual: number;
    /** `sum(self terms) − sum(opp terms)`, the pre-terminal material margin. */
    margin: number;
    /** The number the 1-ply greedy policy actually orders candidates by. */
    policyValue: number;
};

/**
 * Read the feature vector of an already-settled probe state, from `botId`'s
 * perspective. Pure: `settled` is only read.
 *
 * Cost is one `evaluateBreakdown` plus one `policyValueOfSettled` per fittable
 * weight — arithmetic over an existing state, no resolution, no search.
 */
export function featuresOfSettled(
    settled: GameState,
    botId: string,
    weights: EvalWeights = DEFAULT_EVAL_WEIGHTS
): FeatureVector {
    const breakdown = evaluateBreakdown(settled, botId, weights);
    const terms = {} as Record<keyof EvalTerms, number>;
    for (let i = 0; i < EVAL_TERM_KEYS.length; i++) {
        const key = EVAL_TERM_KEYS[i];
        terms[key] = breakdown.self[key] - breakdown.opp[key];
    }

    const base = policyValueOfSettled(settled, botId, weights);
    const basis = {} as Record<FittableWeightKey, number>;
    let explained = 0;
    for (let i = 0; i < FITTABLE_WEIGHT_KEYS.length; i++) {
        const key = FITTABLE_WEIGHT_KEYS[i];
        const w = weightValue(weights, key);
        const h = stepFor(w);
        const bumped = policyValueOfSettled(
            settled,
            botId,
            withWeight(weights, key, w + h)
        );
        const units = (bumped - base) / h;
        basis[key] = units;
        explained += w * units;
    }

    return {
        terms,
        basis,
        residual: base - explained,
        margin: breakdown.margin,
        policyValue: base,
    };
}

/** `a − b`, componentwise, over the fittable basis. */
export function subtractBasis(
    a: Record<FittableWeightKey, number>,
    b: Record<FittableWeightKey, number>
): Record<FittableWeightKey, number> {
    const out = {} as Record<FittableWeightKey, number>;
    for (let i = 0; i < FITTABLE_WEIGHT_KEYS.length; i++) {
        const key = FITTABLE_WEIGHT_KEYS[i];
        out[key] = a[key] - b[key];
    }
    return out;
}

/** `a − b`, componentwise, over the `EvalTerms` breakdown. */
export function subtractTerms(
    a: Record<keyof EvalTerms, number>,
    b: Record<keyof EvalTerms, number>
): Record<keyof EvalTerms, number> {
    const out = {} as Record<keyof EvalTerms, number>;
    for (let i = 0; i < EVAL_TERM_KEYS.length; i++) {
        const key = EVAL_TERM_KEYS[i];
        out[key] = a[key] - b[key];
    }
    return out;
}

/** `w · x` over the fittable basis — the part of a policy-value difference a
 *  weight fit can actually move. With `weights` other than the vector the
 *  basis was read at, this is the FIRST-ORDER prediction of that part, not an
 *  identity; see the header. */
export function scoreBasis(
    basis: Record<FittableWeightKey, number>,
    weights: EvalWeights = DEFAULT_EVAL_WEIGHTS
): number {
    let total = 0;
    for (let i = 0; i < FITTABLE_WEIGHT_KEYS.length; i++) {
        const key = FITTABLE_WEIGHT_KEYS[i];
        total += weightValue(weights, key) * basis[key];
    }
    return total;
}

// ── THE GENERATED COLUMNS' BASIS (ADR 0186, Decisions 1 and 4) ────────────
//
// The Weight Fit prices the generated columns as a correction that starts at
// zero (`generatedVector/correction.ts`), so it needs, per candidate, the
// same thing it reads for every hand-written weight: `∂ policyValue / ∂ g_c`,
// the margin points one unit of column `c`'s weight moves the number the
// decider orders on.
//
// The Evaluation adds `g_c · count_c` to the side the column is counted on and
// subtracts the opponent's total, and nothing else reads the table, so the
// policy value is AFFINE in the table: the derivative is `+count_c` for a
// `self` column and `−count_c` for an `opp` one — wherever the policy value
// reads the material margin at all. A terminal board does not (a won game is
// worth `winScore`, whatever its margin), and neither would a correction that
// re-evaluated some other board. So the signed counts are a CLAIM, checked
// against the engine with one probe evaluation per candidate: a table pricing
// every column the board touches, each at its own weight. When the engine's
// answer is the claim's, the signed counts are the basis; when it is not, every
// column is bumped on its own, which is exact because the value is affine.

/** A sparse basis over named columns: `[name, value]` rows, names strictly
 *  ascending in code-unit order — one canonical form for any set of named
 *  columns, so two bases are equal exactly when their rows are. */
export type NamedBasis = readonly (readonly [string, number])[];

/** Code-unit order: deterministic, locale-free. */
function byName(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
}

/** The probe weight of the `j`-th column of a linearity check: distinct
 *  across neighbours and exact in binary, so a coincidence in the check needs
 *  a non-affine reading that cancels on eight different weights. */
function probeWeight(j: number): number {
    return 1 + (j % 8) / 8;
}

/** How far the engine may stray from the claimed affine reading before the
 *  claim is refused: float noise on a value that may be a terminal ~1e6. */
function affineTolerance(base: number): number {
    return 1e-6 * Math.max(1, Math.abs(base));
}

/**
 * The generated columns' basis of an already-settled probe state, read for
 * `botId`: `∂ policyValue / ∂ g_c` for every column the board touches, zero
 * rows omitted (header above). `weights` must carry no generated table — the
 * basis is read at the zero correction the fit starts from.
 */
export function generatedBasisOfSettled(
    settled: GameState,
    botId: string,
    weights: EvalWeights = DEFAULT_EVAL_WEIGHTS
): NamedBasis {
    if (weights.generatedWeights !== undefined) {
        throw new Error(
            "generated basis: read at the zero correction, the weights carry a generated table"
        );
    }
    const vector = generatedVector(settled, botId);
    if (vector.columns.length === 0) return [];
    const names = generatedColumns();
    const side = sideOfColumns();
    const claimed: [string, number][] = [];
    for (let i = 0; i < vector.columns.length; i++) {
        const column = vector.columns[i];
        const count = vector.counts[i];
        claimed.push([names[column], side[column] === 1 ? -count : count]);
    }
    claimed.sort((a, b) => byName(a[0], b[0]));

    const base = policyValueOfSettled(settled, botId, weights);
    const probe: Record<string, number> = {};
    let expected = 0;
    for (let j = 0; j < claimed.length; j++) {
        const w = probeWeight(j);
        probe[claimed[j][0]] = w;
        expected += w * claimed[j][1];
    }
    const priced = policyValueOfSettled(settled, botId, {
        ...weights,
        generatedWeights: probe as GeneratedWeights,
    });
    if (Math.abs(priced - base - expected) <= affineTolerance(base)) {
        return claimed;
    }
    const out: [string, number][] = [];
    for (let j = 0; j < claimed.length; j++) {
        const name = claimed[j][0];
        const bumped = policyValueOfSettled(settled, botId, {
            ...weights,
            generatedWeights: { [name]: 1 },
        });
        const units = bumped - base;
        if (units !== 0) out.push([name, units]);
    }
    return out;
}

// ── THE CARD RESIDUAL'S COUNTS (ADR 0186, Decision 4) ─────────────────────
//
// A Card Residual is a correction to what the Evaluation makes of one card,
// over and above its mechanics (GLOSSARY). Its unit is one copy of that card
// in one zone, on one side: a card in hand and the same card on the
// battlefield are different worth, and a cast moves one into the other, so a
// residual keyed by card alone could never see a cast. Read on the zones the
// seat can see: its own hand, both battlefields, graveyards and exiles —
// never a library, never the opponent's hand (the search's sample of it is
// not a position anybody judged). Signed like a generated column: a `self`
// copy is worth its residual to the seat, an `opp` copy is subtracted.
//
// The Evaluation never reads a residual (the fit only REPORTS it), so there is
// no engine reading to check these counts against: the signed count IS the
// definition.

const RESIDUAL_ZONES_SELF = [
    "hand",
    "battlefield",
    "graveyard",
    "exile",
] as const;
const RESIDUAL_ZONES_OPP = ["battlefield", "graveyard", "exile"] as const;

/** The name of one Card Residual unit: the card's name (its definition id
 *  when the registry has no definition for it), the zone, the side. A name,
 *  not a printing: a residual is about the card, and every printing of one
 *  card is the same card. */
export function cardResidualKey(
    card: string,
    zone: string,
    side: "self" | "opp"
): string {
    return `${card}@${zone}.${side}`;
}

/** The Card Residual counts of a settled probe state, read for `botId`,
 *  signed by side, zero rows omitted (header above). */
export function cardResidualBasisOfSettled(
    settled: GameState,
    botId: string
): NamedBasis {
    const counts = new Map<string, number>();
    for (let i = 0; i < settled.players.length; i++) {
        const player = settled.players[i];
        const self = player.id === botId;
        const zones = self ? RESIDUAL_ZONES_SELF : RESIDUAL_ZONES_OPP;
        for (let z = 0; z < zones.length; z++) {
            const zone = zones[z];
            const cards = player[zone];
            for (let c = 0; c < cards.length; c++) {
                const cardId = cards[c].card.id;
                if (typeof cardId !== "string") continue;
                const key = cardResidualKey(
                    tryGetDefinition(cardId)?.name ?? cardId,
                    zone,
                    self ? "self" : "opp"
                );
                counts.set(key, (counts.get(key) ?? 0) + (self ? 1 : -1));
            }
        }
    }
    const out: [string, number][] = [];
    counts.forEach((value, key) => {
        if (value !== 0) out.push([key, value]);
    });
    out.sort((a, b) => byName(a[0], b[0]));
    return out;
}

/** `a − b` over two named bases, zero rows omitted, same canonical order. */
export function subtractNamedBasis(a: NamedBasis, b: NamedBasis): NamedBasis {
    const out: [string, number][] = [];
    let i = 0;
    let j = 0;
    while (i < a.length || j < b.length) {
        const order =
            i >= a.length ? 1 : j >= b.length ? -1 : byName(a[i][0], b[j][0]);
        let name: string;
        let value: number;
        if (order === 0) {
            name = a[i][0];
            value = a[i++][1] - b[j++][1];
        } else if (order < 0) {
            name = a[i][0];
            value = a[i++][1];
        } else {
            name = b[j][0];
            value = -b[j++][1];
        }
        if (value !== 0) out.push([name, value]);
    }
    return out;
}
