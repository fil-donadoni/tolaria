// The committed weights against the fit of the committed lock (issue #13849):
// `bun run bot:refit --check`'s weights step reads `fittedWeightsLag`. The fit
// reads the committed weights on paths that never take the fit base, so two
// refits apart the vector moves in its sixth significant digit; a lag is a
// move past `FIT_REPRODUCTION_TOLERANCE`, never that jitter.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
    DEFAULT_EVAL_WEIGHTS,
    FIT_BASE_EVAL_WEIGHTS,
    type EvalWeights,
} from "../evalWeights";
import {
    EVAL_WEIGHTS_PATH,
    FIT_REPRODUCTION_TOLERANCE,
    fittedWeightsLag,
    formatWeightsLag,
    readFittedWeights,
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

describe("the committed weights, read back from their literal (issue #13849)", () => {
    const source = readFileSync(
        resolve(__dirname, "../../../..", EVAL_WEIGHTS_PATH),
        "utf8"
    );

    it("reads every fittable weight the generated file commits", () => {
        expect(
            fittedWeightsLag(
                DEFAULT_EVAL_WEIGHTS,
                readFittedWeights(source, FIT_BASE_EVAL_WEIGHTS),
                0
            )
        ).toEqual([]);
    });

    it("reads what a rewrite wrote, nested ones included", () => {
        const fitted = moved("boardRemoval", 0.93);
        const rewritten = source.replace(
            `boardRemoval: ${DEFAULT_EVAL_WEIGHTS.latent.boardRemoval},`,
            `boardRemoval: ${fitted.latent.boardRemoval},`
        );
        expect(rewritten).not.toBe(source);
        expect(
            fittedWeightsLag(
                readFittedWeights(rewritten, FIT_BASE_EVAL_WEIGHTS),
                fitted,
                0
            )
        ).toEqual([]);
    });
});
