// The committed `DEFAULT_EVAL_WEIGHTS` literal, rewritten by a promotion
// (issue #3583, ADR 0128 §7).
//
// Widening the Verdict Lock and moving the committed weights are ONE change:
// the reproducibility guard (`weightFit.bot.test.ts`) re-fits the corpus the
// lock names and demands the literal, so a lock committed without its weights
// is red until they follow. `verdicts:promote` therefore writes both, and the
// literal it writes is `formatFittedWeights` — the same block
// `bun run fit:weights` prints — spliced over the body of the one declaration
// in the generated `fittedEvalWeights.ts` (issue #7653: a whole file, so the
// base writes it after each merge and a PR never carries it). Everything
// around the body (the header comment, the file) is left byte for byte.

import type { EvalWeights, LatentWeights } from "../evalWeights";
import { formatFittedWeights, type WeightFitResult } from "./fit";
import { EVAL_WEIGHTS_PATH } from "./promotion";

const DECLARATION = "export const FITTED_EVAL_WEIGHTS = Object.freeze({\n";
const CLOSE = "\n});";

/** `source` (the contents of `EVAL_WEIGHTS_PATH`) with the fittable keys of
 *  `FITTED_EVAL_WEIGHTS` replaced by `result`'s fitted vector. Throws when the
 *  declaration is not there exactly once, rather than guessing where to write. */
export function rewriteDefaultEvalWeights(
    source: string,
    result: WeightFitResult
): string {
    const start = source.indexOf(DECLARATION);
    if (start < 0 || source.indexOf(DECLARATION, start + 1) >= 0) {
        throw new Error(
            `${EVAL_WEIGHTS_PATH}: expected exactly one FITTED_EVAL_WEIGHTS declaration`
        );
    }
    const body = start + DECLARATION.length;
    const end = source.indexOf(CLOSE, body);
    if (end < 0) {
        throw new Error(
            `${EVAL_WEIGHTS_PATH}: the FITTED_EVAL_WEIGHTS declaration never closes`
        );
    }
    return (
        source.slice(0, body) + formatFittedWeights(result) + source.slice(end)
    );
}

const TOP_LEVEL = /^ {4}(\w+): (-?[\d.]+(?:e[-+]?\d+)?),$/;
const NESTED = /^ {8}(\w+): (-?[\d.]+(?:e[-+]?\d+)?),$/;

/** The weights `source`'s `FITTED_EVAL_WEIGHTS` literal commits, over `base`
 *  — the vector `DEFAULT_EVAL_WEIGHTS` is when `source` is the committed
 *  file. A step handed the file as text reads it here, not from the module
 *  it runs beside (issue #13849). */
export function readFittedWeights(
    source: string,
    base: EvalWeights
): EvalWeights {
    const start = source.indexOf(DECLARATION);
    const end = start < 0 ? -1 : source.indexOf(CLOSE, start);
    if (end < 0) {
        throw new Error(
            `${EVAL_WEIGHTS_PATH}: no FITTED_EVAL_WEIGHTS declaration to read`
        );
    }
    const top: Record<string, number> = {};
    const latent: Record<string, number> = {};
    const lines = source.slice(start + DECLARATION.length, end).split("\n");
    for (let i = 0; i < lines.length; i++) {
        const nested = NESTED.exec(lines[i]);
        if (nested) {
            latent[nested[1]] = Number(nested[2]);
            continue;
        }
        const own = TOP_LEVEL.exec(lines[i]);
        if (own) top[own[1]] = Number(own[2]);
    }
    return {
        ...base,
        ...top,
        latent: { ...base.latent, ...(latent as Partial<LatentWeights>) },
    } as EvalWeights;
}
