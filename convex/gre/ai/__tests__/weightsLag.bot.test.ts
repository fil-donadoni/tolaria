// The committed weights against the fit of the committed lock (issue #13849):
// `bun run bot:refit --check`'s weights step reads `fittedWeightsLag`. The fit
// reads the committed weights on paths that never take the fit base, so two
// refits apart the vector moves in its sixth significant digit; a lag is a
// move past `FIT_REPRODUCTION_TOLERANCE`, never that jitter.
import { describe, expect, it } from "vitest";
import { DEFAULT_EVAL_WEIGHTS, type EvalWeights } from "../evalWeights";
import {
    FIT_REPRODUCTION_TOLERANCE,
    fittedWeightsLag,
    formatWeightsLag,
} from "../verdicts";

const moved = (
    key: "boardRemoval" | "manaWeight",
    factor: number
): EvalWeights =>
    key === "boardRemoval"
        ? {
              ...DEFAULT_EVAL_WEIGHTS,
              latent: {
                  ...DEFAULT_EVAL_WEIGHTS.latent,
                  boardRemoval:
                      DEFAULT_EVAL_WEIGHTS.latent.boardRemoval * factor,
              },
          }
        : {
              ...DEFAULT_EVAL_WEIGHTS,
              manaWeight: DEFAULT_EVAL_WEIGHTS.manaWeight * factor,
          };

describe("the committed weights against the lock's fit (issue #13849)", () => {
    it("names every fittable weight the fit moved past the tolerance, nested ones by path", () => {
        const fitted = moved("boardRemoval", 0.93);
        const lag = fittedWeightsLag(DEFAULT_EVAL_WEIGHTS, fitted);
        expect(lag.map((l) => l.key)).toEqual(["latent.boardRemoval"]);
        expect(lag[0]).toMatchObject({
            committed: DEFAULT_EVAL_WEIGHTS.latent.boardRemoval,
            fitted: fitted.latent.boardRemoval,
        });
        expect(formatWeightsLag(lag)).toContain("latent.boardRemoval");
    });

    it("reads a move inside the tolerance as no lag: the refit's own jitter", () => {
        const jitter = 1 + FIT_REPRODUCTION_TOLERANCE / 10;
        expect(
            fittedWeightsLag(DEFAULT_EVAL_WEIGHTS, moved("manaWeight", jitter))
        ).toEqual([]);
        const past = 1 + FIT_REPRODUCTION_TOLERANCE * 10;
        expect(
            fittedWeightsLag(
                DEFAULT_EVAL_WEIGHTS,
                moved("manaWeight", past)
            ).map((l) => l.key)
        ).toEqual(["manaWeight"]);
    });
});
