// Verdict → Eval Pairs (issue #3400, PRD #3397, ADR 0124 §2).
//
// An Eval Pair is the evaluation's OWN correctness metric, beside the blade
// suite's: the board after the right move must outscore the board after every
// other candidate under the evaluation alone — no search, microseconds. This
// module is the bridge, and it is deliberately thin: it rebuilds the position,
// re-enumerates, applies each candidate through the SAME 1-ply settled probe
// the rollout policy uses (`policyProbeState` + `policyValueOfSettled`,
// `search.ts`), and differences the feature vectors.
//
// WHY THE PRODUCTION PROBE AND NOT A LOCAL ONE. The pair's whole claim is
// "the decider ranks these two the wrong way round". A bridge that cloned,
// applied and evaluated on its own would be measuring a decider nobody uses:
// it would miss the one-resolution lookahead (so removal would look like pure
// cost), the mover-owned settle of a suspended resolution (issue #3293: a
// creature that has entered but not yet been sacrificed), and the two combat
// corrections `policyValue` folds in. The seam exists precisely so this cannot
// happen, and splitting `policyValue` in two (issue #3400) is what lets the
// probe run once while the SCORING runs once per fittable weight.
//
// THE TWO CONSTRAINT SHAPES. A `right` verdict yields one pair per other
// candidate: right must outrank each. A `forbidden` verdict — the blade
// `forbidden` expectation, which names no right answer because its author
// did not claim to know one — yields the weaker "the best non-forbidden
// candidate must outrank this forbidden one", one pair per forbidden
// candidate. "Best" is read under the CURRENT weights, which makes the pair
// weight-dependent: it is a statement about the ordering a specific evaluation
// produces, and a refit re-derives it. Documented rather than hidden, because
// a fit consuming these must know that the forbidden constraints move under it
// while the `right` ones do not.
//
// TIMING PAIRS (issue #4764). A pair whose two sides are "pass" and a
// DEFERRABLE action (`ai/deferral.ts`) states WHEN to act, not what: "pass"
// over a draw instant in the mover's own main phase and "cast it" at the
// opponent's end step are one rule — keep mana open, act in the last window —
// and acting now or later reaches the same board when nothing happens in
// between. The fit reads a position's terms, never its window, so it can only
// answer such a pair by bending material weights (measured on the first
// promotion's corpus, issue #4761: three blade `must` entries reddened through
// `colorCoverageWeight`, `manaWeight` and `latent.pump`). So both directions —
// pass over a deferrable action in an EARLIER window, a deferrable action over
// pass in the LAST window (`isLastDeferralWindow`) — are built exactly like
// any pair and routed to `timing` instead of `pairs`: never fitted, never
// dropped silently, and checked by the search (`verdicts:search`).

import { currentAbilityId } from "../../../cards/retiredAbilityIds";
import { cloneGameState } from "../../clone";
import { canonicalTargetOrderer } from "../../canonicalMoveKey";
import type { EvalTerms } from "../../evaluate";
import { enumerateMoves, type Move } from "../../moves";
import type { GameState } from "../../state";
import {
    actionCommutesWithStack,
    answeredStackItemId,
    applyMoveInSearch,
    decidingPlayer,
    defersPastStack,
    moveKey,
    passEndsStep,
    passResolvedItemId,
    policyProbeState,
} from "../../search";
import { DEFAULT_EVAL_WEIGHTS, type EvalWeights } from "../evalWeights";
import { isDeferrableAction, isLastDeferralWindow } from "../deferral";
import { makeInterchangeableKeyer } from "../interchangeable";
import { seatPlayerId } from "../blade/matcher";
import {
    cardResidualBasisOfSettled,
    featuresOfSettled,
    generatedBasisOfSettled,
    scoreBasis,
    subtractNamedBasis,
    type NamedBasis,
    subtractBasis,
    subtractTerms,
    type FeatureVector,
    type FittableWeightKey,
} from "./features";
import {
    buildVerdictState,
    candidateMoves,
    unprunedCandidateMoves,
} from "./position";
import type { Verdict, VerdictCandidate } from "./types";
import {
    preparedVerdict,
    redressResult,
    rememberResult,
    resultMemoKey,
    verdictMemoKey,
    type EvalPairsMemo,
    type PreparedVerdict,
} from "./evalPairsMemo";
import { CLASS_OF_MOVE_KIND } from "./coverage";

/** One constraint the evaluation must satisfy: `right` must outrank `other`. */
export type EvalPair = {
    verdictId: string;
    /** `right` — the judge named this candidate. `forbidden` — the judge only
     *  ruled the other one out, and `right` is whichever non-forbidden
     *  candidate the current weights like best. */
    kind: "right" | "forbidden";
    rightIndex: number;
    otherIndex: number;
    right: VerdictCandidate;
    other: VerdictCandidate;
    /** `x(right) − x(other)` over the evaluation's per-term breakdown, in
     *  margin points — the human-readable half. */
    terms: Record<keyof EvalTerms, number>;
    /** `x(right) − x(other)` over the fittable, unweighted basis — the `x` of
     *  ADR 0124 §3's `w · (x(right) − x(other)) ≥ δ`. */
    basis: Record<FittableWeightKey, number>;
    /** `w · basis` under the weights the pair was built with: the part of the
     *  gap a weight fit can actually move. */
    fittableDelta: number;
    /** The FULL policy-value gap, fittable part plus residual. Positive means
     *  the evaluation already ranks the pair correctly — this is the number
     *  the 1-ply greedy decider orders on, so it, not `fittableDelta`, is what
     *  "satisfied" means. */
    delta: number;
};

/** Everything one verdict produced: its candidates' feature vectors, the
 *  pairs, and — when the position no longer yields them — why not. */
export type VerdictPairs = {
    verdict: Verdict;
    pairs: EvalPair[];
    /** The TIMING pairs (issue #4764, header): built like `pairs`, never
     *  fitted. Empty when the verdict yielded an error. */
    timing: EvalPair[];
    /** One per candidate, in the verdict's own candidate order. Empty when
     *  the verdict could not be evaluated. */
    features: FeatureVector[];
    /** Non-empty when the verdict yielded no pairs. A REBUILT position that no
     *  longer offers the judged candidates is a finding (the verdict has gone
     *  stale against the engine), never something to paper over.
     *
     *  ONE of its values is not staleness: "every disallowed candidate is
     *  interchangeable with the allowed one" (issue #3593) says the verdict
     *  expresses no constraint at all — it was always vacuous, and the engine
     *  has not moved under it. `coverage.ts` counts every error in its `stale`
     *  column, so such a verdict is mislabelled there; it wants a column of its
     *  own. Zero verdicts in the corpus reach it today
     *  (`docs/findings/3593-vacuous-verdict-reads-as-stale.md`). */
    error?: string;
};

/** The settled 1-ply probe of one candidate: the board every reading of that
 *  candidate is taken from. One function, so a second reader of the same
 *  board (the generated vector, ADR 0186) cannot probe it differently from
 *  {@link candidateFeatures}. */
export function candidateSettledState(
    state: GameState,
    botId: string,
    move: Move,
    weights: EvalWeights = DEFAULT_EVAL_WEIGHTS
): GameState {
    const probe = cloneGameState(state);
    applyMoveInSearch(probe, botId, move);
    // `moverId` is the bot itself: a verdict is always about the seat that
    // owed the decision, so the settle may answer the choices that seat owns.
    return policyProbeState(
        probe,
        move,
        weights,
        botId,
        passEndsStep(state, botId),
        answeredStackItemId(state, botId, move),
        passResolvedItemId(state, botId)
    );
}

/** The settled 1-ply probe of one candidate, and its features. Exported so a
 *  test can assert on one candidate without building the pairs. */
export function candidateFeatures(
    state: GameState,
    botId: string,
    move: Move,
    weights: EvalWeights = DEFAULT_EVAL_WEIGHTS
): FeatureVector {
    return featuresOfSettled(
        candidateSettledState(state, botId, move, weights),
        botId,
        weights
    );
}

/**
 * The Eval Pairs a verdict yields under `weights`.
 *
 * Rebuilds the position through the production blade builder, re-enumerates
 * through the production enumerator, and matches the verdict's candidates BY
 * KEY. A key the rebuilt position no longer offers is an error on the whole
 * verdict rather than a dropped candidate: a pair set missing the very move
 * the judge ruled out would silently assert something weaker than what was
 * said.
 *
 * `memo` (`evalPairsMemo.ts`) makes a whole-corpus caller pay for each
 * verdict once per weight vector and rebuild its position once in all. The
 * result equals the cold build's, with pair objects of its own; the numeric
 * records it shares with later calls (features, each pair's terms and basis)
 * come back frozen.
 */
export function evalPairsOf(
    verdict: Verdict,
    weights: EvalWeights = DEFAULT_EVAL_WEIGHTS,
    memo?: EvalPairsMemo
): VerdictPairs {
    if (!memo) return builtEvalPairs(verdict, weights, undefined, undefined);
    const verdictKey = verdictMemoKey(verdict);
    const key = resultMemoKey(verdictKey, weights);
    const cached = memo.results.get(key);
    if (cached) return redressResult(cached, verdict);
    const out = builtEvalPairs(verdict, weights, memo, verdictKey);
    rememberResult(memo, key, out);
    return redressResult(out, verdict);
}

/** The weight-independent prefix: the rebuilt position, the seat that owes
 *  the decision on it, and the verdict's candidates as enumerated moves. */
function prepareVerdict(verdict: Verdict): PreparedVerdict {
    let state: GameState;
    try {
        state = buildVerdictState(verdict);
    } catch (error) {
        return {
            error: `position could not be rebuilt: ${
                error instanceof Error ? error.message : `${error}`
            }`,
        };
    }

    const botId = seatPlayerId(state, verdict.seat);
    if (decidingPlayer(state) !== botId) {
        return {
            error: `seat "${verdict.seat}" owes no decision on the rebuilt position`,
        };
    }

    const resolved = resolveVerdictMoves(verdict, state, botId);
    if ("error" in resolved) return resolved;
    return { state, botId, moves: resolved.moves };
}

function builtEvalPairs(
    verdict: Verdict,
    weights: EvalWeights,
    memo: EvalPairsMemo | undefined,
    verdictKey: string | undefined
): VerdictPairs {
    const fail = (error: string): VerdictPairs => ({
        verdict,
        pairs: [],
        timing: [],
        features: [],
        error,
    });

    const prepared = preparedVerdict(memo, verdictKey, () =>
        prepareVerdict(verdict)
    );
    if ("error" in prepared) return fail(prepared.error);
    const { state, botId, moves } = prepared;

    const features = moves.map((move) =>
        candidateFeatures(state, botId, move, weights)
    );

    const pairOf = (
        kind: EvalPair["kind"],
        rightIndex: number,
        otherIndex: number
    ): EvalPair => {
        const basis = subtractBasis(
            features[rightIndex].basis,
            features[otherIndex].basis
        );
        return {
            verdictId: verdict.id,
            kind,
            rightIndex,
            otherIndex,
            right: verdict.candidates[rightIndex],
            other: verdict.candidates[otherIndex],
            terms: subtractTerms(
                features[rightIndex].terms,
                features[otherIndex].terms
            ),
            basis,
            fittableDelta: scoreBasis(basis, weights),
            delta:
                features[rightIndex].policyValue -
                features[otherIndex].policyValue,
        };
    };

    // BOTH answer shapes reduce to the same constraint — "the best of the
    // allowed set must outrank every disallowed candidate" — because both say
    // the same kind of thing about a DECIDER that picks one move: a `right`
    // verdict is satisfied when the pick is in its set, a `forbidden` one when
    // the pick is outside its set. The two differ only in which side of the
    // partition the judge named.
    const named = new Set(
        verdict.answer.kind === "right"
            ? verdict.answer.rightIndexes
            : verdict.answer.forbiddenIndexes
    );
    const indexes = moves.map((_, i) => i);
    const allowed =
        verdict.answer.kind === "right"
            ? indexes.filter((i) => named.has(i))
            : indexes.filter((i) => !named.has(i));
    const disallowed = indexes.filter((i) => !allowed.includes(i));
    if (allowed.length === 0) return fail("no candidate is allowed");
    if (disallowed.length === 0) {
        return fail("every candidate is allowed — no constraint to express");
    }
    // "Best" under the CURRENT weights, ties broken by candidate order so the
    // choice is deterministic. That makes a MULTI-candidate constraint
    // weight-dependent — it is a statement about the ordering a specific
    // evaluation produces, and a refit re-derives it. A single-candidate
    // `right` verdict (every in-play one) has no choice to make and is
    // therefore weight-independent, which is the common case.
    const best = allowed.reduce((a, b) =>
        features[b].policyValue > features[a].policyValue ? b : a
    );
    // A pair whose two sides resolve to the SAME move is not a constraint: it
    // says a move must outrank itself, which every weight vector satisfies at
    // delta 0 and which the census then counts as BLIND, inflating the blind
    // column and the denominator alike. It arises exactly where issue #3593
    // says it does — a verdict recorded before the interchangeability
    // collapse, naming one copy of a card as right and its twin as wrong — and
    // was 8 of the 47 blind pairs measured in issue #3588. The verdict's other
    // pairs are untouched.
    //
    // A zero-basis pair carries constant loss and NO gradient, so dropping it
    // leaves the weight fit's optimum exactly where it was; what it changes is
    // what the census reports. Two DISTINCT disallowed candidates that resolve
    // to the same move are deliberately NOT deduplicated here: that would drop
    // pairs the fit actually weighs, and `weightFit.bot.test.ts` would then
    // demand a refit the fit's own guard refuses to bless ("the fitted vector
    // orders FEWER verdicts than the committed one"). The double-counting is a
    // census question, not this slice's.
    const rightKey = moveKey(moves[best]);
    const built = disallowed
        .filter((i) => moveKey(moves[i]) !== rightKey)
        .map((i) => pairOf(verdict.answer.kind, best, i));
    if (built.length === 0) {
        return fail(
            "every disallowed candidate is interchangeable with the allowed one — no constraint to express"
        );
    }
    const isTiming = timingPairClassifier(state, botId, moves);
    const isSequencing = sequencingPairClassifier(state, botId, moves, weights);
    const isUnresolvedPass = unresolvedPassPairClassifier(
        state,
        botId,
        moves,
        weights
    );
    const isResponded = opposingResponsePairClassifier(state, botId, moves);
    const isWhen = (p: EvalPair) =>
        isTiming(p) || isSequencing(p) || isUnresolvedPass(p) || isResponded(p);
    const pairs = built.filter((p) => !isWhen(p));
    const timing = built.filter(isWhen);
    return { verdict, pairs, timing, features };
}

/** The verdict's candidates as the moves `state` enumerates for `botId`, in
 *  the verdict's own order — or why one no longer resolves. Exported for the search
 *  agreement report (`verdicts:search`, issue #4764), which has to map the
 *  search's pick onto the SAME candidate a pair names. */
export function resolveVerdictMoves(
    verdict: Verdict,
    state: GameState,
    botId: string
): { moves: Move[] } | { error: string } {
    const offered = candidateResolver(
        state,
        botId,
        candidateMoves(state, botId)
    );
    // A verdict recorded BEFORE a dominance proof existed may name a move the
    // proof now denies: still legal, no longer offered. The judgement stands
    // (the judge ranked it against the others on this very position), so it
    // is read off the unpruned set instead of retiring the whole verdict —
    // the rule the interchangeability collapse set below. Built only on a
    // miss. A candidate neither set holds is stale.
    let legal: ((key: string) => Move | undefined) | undefined;
    const moves: Move[] = [];
    const candidateList = verdict.candidates;
    for (let i = 0; i < candidateList.length; i++) {
        const candidate = candidateList[i];
        let move = offered(candidate.key);
        if (!move) {
            legal ??= candidateResolver(
                state,
                botId,
                unprunedCandidateMoves(state, botId)
            );
            move = legal(candidate.key);
        }
        if (!move) {
            return {
                error: `candidate no longer enumerated on the rebuilt position: ${candidate.description}`,
            };
        }
        moves.push(move);
    }
    return { moves };
}

/** A stored candidate key → the move of `enumerated` it names, matched BY
 *  KEY, then by interchangeability (issue #3593, below). */
function candidateResolver(
    state: GameState,
    botId: string,
    enumerated: readonly Move[]
): (key: string) => Move | undefined {
    const byKey = new Map<string, Move>();
    for (let i = 0; i < enumerated.length; i++) {
        const move = enumerated[i];
        byKey.set(moveKey(move), move);
    }

    // The interchangeability collapse (issue #3593) means a candidate set no
    // longer holds every copy of a card: a verdict RECORDED BEFORE IT may name
    // the copy that was collapsed away, and its `moveKey` then resolves
    // against nothing. That would report the whole verdict stale and drop
    // every one of its pairs — judgements that are perfectly good, thrown away
    // over which of two identical Brushlands the judge happened to click. So a
    // key that misses is re-read as a MOVE and matched by interchangeability,
    // which lands on the representative by construction.
    const collapseKeyOf = makeInterchangeableKeyer(state);
    const byCollapseKey = new Map<string, Move>();
    for (let i = 0; i < enumerated.length; i++) {
        const move = enumerated[i];
        const key = collapseKeyOf(move);
        if (!byCollapseKey.has(key)) byCollapseKey.set(key, move);
    }
    // The collapse key of an activation read WITHOUT its payment plan.
    const planlessKey = (move: Move): string =>
        collapseKeyOf(
            move.kind === "activate-ability" ? { ...move, tapPlan: [] } : move
        );
    const byPlanlessKey = new Map<string, Move>();
    for (let i = 0; i < enumerated.length; i++) {
        const move = enumerated[i];
        if (move.kind !== "activate-ability") continue;
        const key = planlessKey(move);
        if (!byPlanlessKey.has(key)) byPlanlessKey.set(key, move);
    }
    // Issue #10855 — an accepted cost's graveyard and discard legs are not
    // choices the candidate set offers: `choiceCandidates.ts` ranks each by
    // `prospectiveCardWorth` and emits ONE set (the sacrifice leg, which it
    // enumerates set by set, is a real choice and stays exact), so a verdict
    // judged "pay or not", never which cards. That ranking reads the fitted
    // weights, so a refit can pick another set and the recorded key then names
    // cards the rebuilt position no longer offers as a whole. Re-read such a
    // key by its other legs and the ranked legs' SIZES, and only where exactly
    // one enumerated accept answers — an ambiguous match (`null`) stays stale.
    // The pair then reads the features of the set the Bot ranks today, which
    // the judgement never looked at.
    const rankedLeglessKey = (
        move: Extract<Move, { kind: "may-pay" }>
    ): string => {
        const { graveyardIds, discardIds, ...rest } = move;
        return `${collapseKeyOf(rest)}#graveyard=${graveyardIds?.length ?? -1}#discard=${discardIds?.length ?? -1}`;
    };
    const hasRankedLeg = (move: Extract<Move, { kind: "may-pay" }>) =>
        move.accept &&
        (move.graveyardIds !== undefined || move.discardIds !== undefined);
    const byRankedLeglessKey = new Map<string, Move | null>();
    for (let i = 0; i < enumerated.length; i++) {
        const move = enumerated[i];
        if (move.kind !== "may-pay" || !hasRankedLeg(move)) continue;
        const key = rankedLeglessKey(move);
        byRankedLeglessKey.set(key, byRankedLeglessKey.has(key) ? null : move);
    }
    // Issue #11151 — a symmetric target group is now announced in the
    // canonical frame (`canonicalTargetOrderer`), no longer in board-walk
    // order, so a verdict recorded before names the same SET in another order
    // and its key resolves against nothing. The arrangement of a symmetric
    // group is how the set was announced, not which decision it is: re-read
    // such a key with its targets arranged in that same canonical frame —
    // never by raw id, which would move an interchangeable copy (the one the
    // collapse above names by ordinal) to another slot — and only where
    // exactly one enumerated move answers. An ORDERED group (CR 601.2c)
    // enumerates every arrangement, so its set is ambiguous (`null`) and
    // stays exact-only.
    const arrangeCanonically = canonicalTargetOrderer(state, botId);
    const targetSetKey = (move: Move): string | undefined => {
        const targets = (move as { targets?: unknown }).targets;
        if (!Array.isArray(targets) || targets.length < 2) return undefined;
        return planlessKey({
            ...move,
            targets: arrangeCanonically(targets),
        } as Move);
    };
    const byTargetSetKey = new Map<string, Move | null>();
    for (let i = 0; i < enumerated.length; i++) {
        const move = enumerated[i];
        const key = targetSetKey(move);
        if (key === undefined) continue;
        byTargetSetKey.set(key, byTargetSetKey.has(key) ? null : move);
    }
    const resolveCandidate = (key: string): Move | undefined => {
        const exact = byKey.get(key);
        if (exact) return exact;
        let stored: Move;
        try {
            stored = JSON.parse(key) as Move;
        } catch {
            return undefined;
        }
        // Issue #4441 — a stored key is untrusted JSON, and the cast above does
        // not make it a `Move`: a kind the union no longer admits would reach
        // the keyer's exhaustive switch and throw. Refuse it here as the stale
        // candidate it is; `CLASS_OF_MOVE_KIND` is the exhaustive kind table.
        if (
            typeof stored !== "object" ||
            stored === null ||
            !Object.prototype.hasOwnProperty.call(
                CLASS_OF_MOVE_KIND,
                stored.kind
            )
        ) {
            return undefined;
        }
        // ADR 0114 — a retired hand-written card's ability id is renamed to
        // its compiled twin's; a verdict recorded under the old id names the
        // same activation, so read it under the new one before matching.
        if (stored.kind === "activate-ability") {
            const renamed = currentAbilityId(stored.abilityId);
            if (renamed !== stored.abilityId) {
                stored = { ...stored, abilityId: renamed };
                const exactRenamed = byKey.get(moveKey(stored));
                if (exactRenamed) return exactRenamed;
            }
        }
        // Only a key naming cards the rebuilt position still holds can be
        // matched this way — `makeInterchangeableKeyer` maps an unresolvable
        // id to itself, so a genuinely stale key stays stale.
        const collapsed = byCollapseKey.get(collapseKeyOf(stored));
        if (collapsed) return collapsed;
        const setKey = targetSetKey(stored);
        const asSet =
            setKey === undefined ? undefined : byTargetSetKey.get(setKey);
        if (asSet) return asSet;
        if (stored.kind === "may-pay") {
            if (!hasRankedLeg(stored)) return undefined;
            return (
                byRankedLeglessKey.get(rankedLeglessKey(stored)) ?? undefined
            );
        }
        if (stored.kind !== "activate-ability") return undefined;
        // Issue #4238 — an activation's `tapPlan` is HOW it is paid, not WHICH
        // decision it is: a verdict recorded before the planner stopped
        // spending a manland on its own animation names the old plan, and its
        // key then resolves against nothing though the activation, its source
        // and its targets are all still enumerated. Re-read it without the
        // plan, so a payment-plan change does not retire a judgement about the
        // activation.
        return byPlanlessKey.get(planlessKey(stored));
    };
    return resolveCandidate;
}

/** Is a pair a TIMING judgement (header)? Both directions, on the verdict's
 *  own rebuilt position: "pass" over a deferrable action in a window that is
 *  not the last, or a deferrable action over "pass" in the last one. Any other
 *  shape — two actions, or "pass" against an action outside the perimeter —
 *  is a question of WHAT, and stays in the fit.
 *
 *  Before the last window the perimeter is the `last-window-deferral` hold
 *  half's own (`defersPastStack`): an inert opposing stack reads as empty,
 *  and so does any stack the action commutes with (issue #9116) — holding
 *  through a surveil trigger, or through a spell the action neither answers
 *  nor depends on, is the same timing judgement as holding on an empty
 *  stack, and a weight bent to answer it would be bent for nothing. In the last window the strict reading stands — the
 *  rule's fire half acts only on an empty stack, so nothing else would own
 *  such a pair. */
export function timingPairClassifier(
    state: GameState,
    botId: string,
    moves: readonly Move[]
): (pair: Pick<EvalPair, "rightIndex" | "otherIndex">) => boolean {
    const last = isLastDeferralWindow(state, botId);
    const deferrable = moves.map((m) =>
        last
            ? isDeferrableAction(state, botId, m)
            : defersPastStack(state, botId, m)
    );
    const isPass = moves.map((m) => m.kind === "pass");
    return ({ rightIndex, otherIndex }) =>
        last
            ? deferrable[rightIndex] && isPass[otherIndex]
            : isPass[rightIndex] && deferrable[otherIndex];
}

/** Is a pair one whose `pass` side reads NOTHING of what the pass does,
 *  against an action that changes what it would have done?
 *
 *  CR 117.4: the top of the stack resolves only once every player has passed
 *  in succession. A `pass` that is the FIRST of the round hands priority to
 *  the other seat and resolves nothing, so its 1-ply leaf is the position
 *  before the pass with the same object still on top of the stack and no
 *  resolution begun — the bot's own sacrifice trigger pending, a Dreadnought
 *  still alive. Against an action that does NOT commute with that stack
 *  (`actionCommutesWithStack`: Stifle the trigger, use the Saga before it is
 *  sacrificed), the two leaves differ by the action's cost while its point —
 *  what the stack would have done without it — sits past the probe, and the
 *  fit can only satisfy the pair by bending a material weight: the
 *  Dreadnought charter pair pulled `latent.disruption` down by ~13 points,
 *  under the threshold a held Mana Drain needs. What the pass hands on is the
 *  search's to read, so the pair rides the timing bucket: built, reported,
 *  never fitted.
 *
 *  Stays in the fit: a `pass` whose probe resolves the top or begins to (the
 *  other seat's pass is already banked), and an action that commutes with the
 *  stack — both leaves then carry the same unresolved stack and differ by the
 *  action's own worth, which is what the fit reads. */
export function unresolvedPassPairClassifier(
    state: GameState,
    botId: string,
    moves: readonly Move[],
    weights: EvalWeights = DEFAULT_EVAL_WEIGHTS
): (pair: Pick<EvalPair, "rightIndex" | "otherIndex">) => boolean {
    const top = state.stack[state.stack.length - 1]?.id;
    const unreadByIndex = new Map<number, boolean>();
    const passUnread = (index: number): boolean => {
        if (top === undefined) return false;
        const cached = unreadByIndex.get(index);
        if (cached !== undefined) return cached;
        const probe = cloneGameState(state);
        applyMoveInSearch(probe, botId, moves[index]);
        const settled = policyProbeState(
            probe,
            moves[index],
            weights,
            botId,
            passEndsStep(state, botId),
            answeredStackItemId(state, botId, moves[index])
        );
        // A resolution suspended on a choice or a target (CR 608.2) has
        // begun: the pass did resolve the top, as far as the probe can.
        const unread =
            settled.stack[settled.stack.length - 1]?.id === top &&
            (settled.pendingChoices?.length ?? 0) === 0 &&
            !settled.pendingTarget;
        unreadByIndex.set(index, unread);
        return unread;
    };
    const commutesByIndex = new Map<number, boolean>();
    const commutes = (index: number): boolean => {
        const cached = commutesByIndex.get(index);
        if (cached !== undefined) return cached;
        const answer = actionCommutesWithStack(
            state,
            botId,
            moves[index],
            weights
        );
        commutesByIndex.set(index, answer);
        return answer;
    };
    return ({ rightIndex, otherIndex }) => {
        const isPassRight = moves[rightIndex].kind === "pass";
        const isPassOther = moves[otherIndex].kind === "pass";
        if (isPassRight === isPassOther) return false;
        const pass = isPassRight ? rightIndex : otherIndex;
        const action = isPassRight ? otherIndex : rightIndex;
        return passUnread(pass) && !commutes(action);
    };
}

/** Is a pair a `pass` held because the OPPONENT can answer the action?
 *
 *  CR 117.3c leaves the caster priority after a spell or an ability goes on
 *  the stack and CR 117.3d hands it on at their pass, so the opponent gets a
 *  window before the action resolves. The 1-ply probe skips that window: it
 *  resolves the action as if nobody answered it. When the opponent holds an
 *  answer there (an untapped graveyard-exile artifact under a mass
 *  reanimation spell), "pass over the action" is right for a reason the probe
 *  never reads, and the fit could only satisfy the pair by bending a material
 *  weight: two such holds pinned `latent.disruption` and `latent.tempo` to
 *  their trust-region floor. What the opponent does with its window is the
 *  search's to read, so the pair rides the timing bucket.
 *
 *  One direction only. The probe's skipped window can only flatter the
 *  action, so a pair that wants the action over `pass` still states a
 *  constraint the fit can read, and so does a pair of two actions (a
 *  question of WHAT, as in `timingPairClassifier`). An "answer" is any
 *  opposing move but `pass`: the enumerator offers a standalone mana ability
 *  only where it reacts to the stack too (a doomed source floating its
 *  mana). */
export function opposingResponsePairClassifier(
    state: GameState,
    botId: string,
    moves: readonly Move[]
): (pair: Pick<EvalPair, "rightIndex" | "otherIndex">) => boolean {
    const answerableByIndex = new Map<number, boolean>();
    const answerable = (index: number): boolean => {
        const cached = answerableByIndex.get(index);
        if (cached !== undefined) return cached;
        const move = moves[index];
        let answer = false;
        if (move.kind === "cast-spell" || move.kind === "activate-ability") {
            const probe = cloneGameState(state);
            applyMoveInSearch(probe, botId, move);
            const responder = decidingPlayer(probe);
            answer =
                probe.stack.length > state.stack.length &&
                responder !== null &&
                responder !== botId &&
                enumerateMoves(probe, responder).some((m) => m.kind !== "pass");
        }
        answerableByIndex.set(index, answer);
        return answer;
    };
    return ({ rightIndex, otherIndex }) =>
        moves[rightIndex].kind === "pass" && answerable(otherIndex);
}

/** A move read without its payment plan: `tapPlan` is HOW a cast or an
 *  activation is paid, and the plan a land drop leaves differs from the one
 *  before it although the decision is the same (issue #4238's reading). */
function planlessMove(move: Move): Move {
    return "tapPlan" in move ? ({ ...move, tapPlan: [] } as Move) : move;
}

/** Is a pair a SEQUENCING judgement (issue #7819)? Two actions, and the
 *  `other` one is still enumerated for the mover once `right` has settled
 *  through the production probe: the judge said which to do FIRST — "play the
 *  land, then cast the Library" — not which to give up. The two 1-ply leaves
 *  differ by the whole `other` move, so the fit could only answer such a pair
 *  by shrinking what `other` is worth: one Verdict Lock land-before-Sylvan-
 *  Library pair pinned `latent.recurrence` to its trust-region floor and
 *  `latent.cardAdvantage` 45 → 31 once the probe priced the Library at all.
 *  The same WHEN question as the timing pairs, so they ride that bucket. Read on the verdict's own rebuilt position; "pass" on either
 *  side is never sequencing (it ends the window — `timingPairClassifier`'s
 *  shape), nor is a `right` whose settle hands the decision away. */
export function sequencingPairClassifier(
    state: GameState,
    botId: string,
    moves: readonly Move[],
    weights: EvalWeights = DEFAULT_EVAL_WEIGHTS
): (pair: Pick<EvalPair, "rightIndex" | "otherIndex">) => boolean {
    // One settle per `right` index, and only when a pair asks: every pair of a
    // verdict shares its `right`, so this is one extra probe per verdict.
    type Offered = { keys: ReadonlySet<string>; keyOf: (m: Move) => string };
    const settledOffers = new Map<number, Offered | null>();
    const offeredAfter = (index: number): Offered | null => {
        const cached = settledOffers.get(index);
        if (cached !== undefined) return cached;
        const probe = cloneGameState(state);
        applyMoveInSearch(probe, botId, moves[index]);
        const settled = policyProbeState(
            probe,
            moves[index],
            weights,
            botId,
            passEndsStep(state, botId),
            answeredStackItemId(state, botId, moves[index])
        );
        // CR 117.3b — the active player receives priority after a spell or
        // ability resolves. The probe resolves without handing priority back
        // (its leaf is scored, never played on), so a drained stack is given
        // to the active player here before asking what it still offers.
        if (
            settled.stack.length === 0 &&
            (settled.pendingChoices?.length ?? 0) === 0 &&
            !settled.pendingTarget
        ) {
            settled.priorityPlayerId = settled.activePlayerId;
        }
        let offered: Offered | null = null;
        if (decidingPlayer(settled) === botId) {
            // Both sides keyed on the SAME settled position, so the copy the
            // interchangeability collapse kept reads as the one the judge named.
            const interchangeable = makeInterchangeableKeyer(settled);
            const keyOf = (m: Move) => interchangeable(planlessMove(m));
            offered = {
                keys: new Set(candidateMoves(settled, botId).map(keyOf)),
                keyOf,
            };
        }
        settledOffers.set(index, offered);
        return offered;
    };
    return ({ rightIndex, otherIndex }) => {
        if (moves[rightIndex].kind === "pass") return false;
        if (moves[otherIndex].kind === "pass") return false;
        const offered = offeredAfter(rightIndex);
        return (
            offered !== null &&
            offered.keys.has(offered.keyOf(moves[otherIndex]))
        );
    };
}

/** What the generated columns and the Card Residuals read of one Eval Pair:
 *  `∂ delta / ∂ g` over each, `right` minus `other` (`features.ts`). */
export type PairGeneratedBasis = {
    /** Over the generated columns, read through the engine. */
    generated: NamedBasis;
    /** Over the Card Residual units; empty unless they were asked for. */
    cards: NamedBasis;
};

/**
 * The generated basis of every pair in `pairs` (ADR 0186, Decision 1), and
 * its Card Residual counts when `cards` is set, keyed by the pair object.
 * Each verdict's position is rebuilt ONCE and each candidate probed once, on
 * the board the pair's fitted basis was read off (`candidateSettledState`),
 * so the two halves of one constraint are one board read two ways.
 *
 * Throws on a pair whose verdict is not in `verdicts` or no longer rebuilds:
 * a pair exists only because its verdict did, so a miss is a corpus handed in
 * wrong, never a pair to skip. `verdicts` bounds what is rebuilt — a caller
 * fitting one side of the held-out split hands in that side alone.
 */
export function pairGeneratedBases(
    verdicts: readonly Verdict[],
    pairs: readonly EvalPair[],
    weights: EvalWeights = DEFAULT_EVAL_WEIGHTS,
    options: { cards?: boolean } = {}
): Map<EvalPair, PairGeneratedBasis> {
    const byId = new Map(verdicts.map((v) => [v.id, v]));
    const pairsOf = new Map<string, EvalPair[]>();
    for (let i = 0; i < pairs.length; i++) {
        const pair = pairs[i];
        const list = pairsOf.get(pair.verdictId);
        if (list) list.push(pair);
        else pairsOf.set(pair.verdictId, [pair]);
    }

    const out = new Map<EvalPair, PairGeneratedBasis>();
    pairsOf.forEach((verdictPairs, verdictId) => {
        const verdict = byId.get(verdictId);
        if (!verdict) {
            throw new Error(`generated basis: no verdict ${verdictId}`);
        }
        const state = buildVerdictState(verdict);
        const botId = seatPlayerId(state, verdict.seat);
        const resolved = resolveVerdictMoves(verdict, state, botId);
        if ("error" in resolved) {
            throw new Error(
                `generated basis of ${verdictId}: ${resolved.error}`
            );
        }
        const { moves } = resolved;
        const read = new Map<number, PairGeneratedBasis>();
        const readAt = (index: number): PairGeneratedBasis => {
            const cached = read.get(index);
            if (cached) return cached;
            const settled = candidateSettledState(
                state,
                botId,
                moves[index],
                weights
            );
            const reading: PairGeneratedBasis = {
                generated: generatedBasisOfSettled(settled, botId, weights),
                cards: options.cards
                    ? cardResidualBasisOfSettled(settled, botId)
                    : [],
            };
            read.set(index, reading);
            return reading;
        };
        for (let i = 0; i < verdictPairs.length; i++) {
            const pair = verdictPairs[i];
            const right = readAt(pair.rightIndex);
            const other = readAt(pair.otherIndex);
            out.set(pair, {
                generated: subtractNamedBasis(right.generated, other.generated),
                cards: subtractNamedBasis(right.cards, other.cards),
            });
        }
    });
    return out;
}
