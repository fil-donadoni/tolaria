// The Eval Pairs memo — a caller-owned cache of `evalPairsOf`.
//
// WHY. A whole-corpus consumer (the reproducibility guard, the ordering
// defence, the blindness census) pushes every verdict through
// `evalPairsOf`, and one test file does so several times: the same verdicts
// at the same weight vector (the registry under `FIT_BASE_EVAL_WEIGHTS`, four
// times in `weightFit.bot.test.ts`), or the same verdicts at a second vector.
// Each call rebuilds the position, re-matches the candidates and re-runs the
// settled 1-ply probe per candidate. The probe dominates (measured in issue
// #11466: ~92% of a verdict's cost, build + match the rest), and it is the
// part weights enter, so the memo keeps two levels:
//
//  - PREPARED, per verdict: the rebuilt position, the deciding seat and the
//    matched moves — everything that does not read the weights.
//  - RESULT, per verdict AND weight vector: the pairs and features.
//
// SOUNDNESS. Keys are the verdict's and the weights' full JSON, never an id:
// two verdicts sharing an `id` with different specs (a test's
// `{ ...fire, spec }`) must not collide. A miss on a content-equal object
// whose keys serialise in another order is only a miss. The memo assumes the
// card registry does not move while it lives — a caller swapping a definition
// (`withTemporaryDefinition`) must not share one across the swap.
//
// ISOLATION, at both boundaries. A prepared position is never handed out: each
// call gets its own `cloneGameState` of it, so whatever one call's probe or
// classifier does to its state cannot reach another call. A result hit is
// re-dressed: fresh pair and result objects bound to THIS call's verdict, the
// numeric records under them (features, terms, basis) frozen, so an
// accidental write throws instead of leaking into the next consumer.
import { cloneGameState } from "../../clone";
import type { Move } from "../../moves";
import type { GameState } from "../../state";
import type { EvalWeights } from "../evalWeights";
import type { EvalPair, VerdictPairs } from "./evalPairs";
import type { Verdict } from "./types";

/** The weight-independent prefix of `evalPairsOf`, or why it failed. */
export type PreparedVerdict =
    | { state: GameState; botId: string; moves: readonly Move[] }
    | { error: string };

export type EvalPairsMemo = {
    prepared: Map<string, PreparedVerdict>;
    results: Map<string, VerdictPairs>;
};

export function createEvalPairsMemo(): EvalPairsMemo {
    return { prepared: new Map(), results: new Map() };
}

export function verdictMemoKey(verdict: Verdict): string {
    return JSON.stringify(verdict);
}

export function resultMemoKey(
    verdictKey: string,
    weights: EvalWeights
): string {
    return `${JSON.stringify(weights)}\u0000${verdictKey}`;
}

/** The prepared prefix for `verdict`, computing it on a miss. The state in a
 *  returned success is a private clone the caller may do anything to. */
export function preparedVerdict(
    memo: EvalPairsMemo | undefined,
    verdict: Verdict,
    verdictKey: string | undefined,
    prepare: () => PreparedVerdict
): PreparedVerdict {
    if (!memo || verdictKey === undefined) return prepare();
    let prepared = memo.prepared.get(verdictKey);
    if (!prepared) {
        prepared = prepare();
        memo.prepared.set(verdictKey, prepared);
    }
    if ("error" in prepared) return prepared;
    return { ...prepared, state: cloneGameState(prepared.state) };
}

function freezeRecord<T extends object>(record: T): T {
    return Object.isFrozen(record) ? record : Object.freeze(record);
}

function freezePair(pair: EvalPair): void {
    freezeRecord(pair.terms);
    freezeRecord(pair.basis);
}

/** Stores `out` under `key` with its numeric records frozen. */
export function rememberResult(
    memo: EvalPairsMemo,
    key: string,
    out: VerdictPairs
): void {
    out.pairs.forEach(freezePair);
    out.timing.forEach(freezePair);
    out.features.forEach((vector) => {
        freezeRecord(vector.terms);
        freezeRecord(vector.basis);
        freezeRecord(vector);
    });
    freezeRecord(out.features);
    memo.results.set(key, out);
}

/** A remembered result as a cold build for `verdict` would return it: the
 *  verdict, the pair objects and their candidates are this call's own. */
export function redressResult(
    cached: VerdictPairs,
    verdict: Verdict
): VerdictPairs {
    const redress = (pair: EvalPair): EvalPair => ({
        ...pair,
        verdictId: verdict.id,
        right: verdict.candidates[pair.rightIndex],
        other: verdict.candidates[pair.otherIndex],
    });
    return {
        ...cached,
        verdict,
        pairs: cached.pairs.map(redress),
        timing: cached.timing.map(redress),
    };
}
