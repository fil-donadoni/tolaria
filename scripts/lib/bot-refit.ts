// The steps of `bun run bot:refit` (issue #6690, ADR 0158 §3).
//
// A Bot change that moves the committed weights or the search's figures reds
// pins in sequence — the reproducibility guard, the search-cost counters, the
// evaluation-value pins — each needing its own fix-forward. This is the one
// step that regenerates them together, and the one check that says which lags.
//
//   bun run bot:refit            re-fit the weights, then re-record every pin
//   bun run bot:refit --check    read-only: the weights against the lock's
//                                fit, and the same pins, asserting
//   bun run bot:refit --derive   write only, no assertion: what `derive:sync`
//                                and `derive:regenerate` run (issue #7653)
//
// What it writes (`REFIT_ARTIFACT_PATHS`) is DERIVED STATE the base owns
// (issue #7653, the pattern ADR 0157 set for the lockfile header): a PR
// carries Bot code only, `derive:sync` refits on the base after each merge,
// the queue's draft refits in its own tree (`derive:regenerate`).
//
// Pure: the plan is data, `scripts/bot-refit.ts` runs it.

/** The derived-figure pins a weight refit or a search change moves. Each is a
 *  bot-node test that asserts a recorded figure; recording is
 *  `RECORD_BOT_PINS=1` (fixtures written by the test) or vitest `-u` (the
 *  census's snapshot file). */
export const BOT_PIN_TESTS = [
    "convex/gre/__tests__/searchCost.bot.test.ts",
    "convex/gre/__tests__/searchForcedPass.bot.test.ts",
    "convex/gre/__tests__/searchLeafScore.bot.test.ts",
    "convex/gre/__tests__/evaluateManaCensus.bot.test.ts",
] as const;

/** The Weight Fit's test file (ADR 0124 §3): its fit-contract half reads the
 *  weights, so the noise guard exempts it. */
export const WEIGHT_FIT_TEST = "convex/gre/ai/__tests__/weightFit.bot.test.ts";

/** The fitted weights — the one artefact fitted FROM the Verdict Lock, so the
 *  one only the refit rebuilds, the only reader of the private pack. */
export const FITTED_WEIGHTS_PATH = "convex/gre/ai/fittedEvalWeights.ts";

/** Every file a refit writes — the fitted weights (`EVAL_WEIGHTS_PATH`) and
 *  the fixture or snapshot each `BOT_PIN_TESTS` file records. Whole files,
 *  each a function of the tree (ADR 0124 §3: the fit is deterministic), so
 *  the base writes them and a PR never carries them (issue #7653). Restated
 *  here so `lib/derive-sync.ts` stays a leaf; pinned equal to the owners'
 *  paths by `__tests__/bot-refit.test.ts` (the weights: `weightFit.bot.test.ts`). */
export const REFIT_ARTIFACT_PATHS: readonly string[] = [
    FITTED_WEIGHTS_PATH,
    "convex/gre/__tests__/fixtures/searchCost.pins.json",
    "convex/gre/__tests__/fixtures/searchForcedPass.pins.json",
    "convex/gre/__tests__/fixtures/searchLeafScore.snapshot.json",
    "convex/gre/__tests__/__snapshots__/evaluateManaCensus.bot.test.ts.snap",
];

export type RefitStep = {
    id: string;
    /** argv, never a shell string. */
    argv: readonly string[];
    env: Readonly<Record<string, string>>;
    /** What a non-zero exit of this step means, for the report. */
    onFail: string;
};

const VITEST_BOT = ["bunx", "vitest", "run", "--project", "bot-node"] as const;

/** Re-fit `DEFAULT_EVAL_WEIGHTS` over the registry + the Verdict Lock and
 *  write the literal. */
export const FIT_WRITE_STEP: RefitStep = {
    id: "weights",
    argv: [
        "bunx",
        "vitest",
        "run",
        "--config",
        "vitest.blade.config.ts",
        "convex/gre/ai/blade/__tests__/weight-fit.spec.ts",
    ],
    env: { BLADE_FIT: "1", BLADE_FIT_WRITE: "1" },
    onFail: "the fit did not run — evalWeights.ts is untouched",
};

/** The per-test timeout the RECORDING step runs under (issue #9300). The
 *  bot-node project's 60 s is an assertion budget; a recording is bounded by
 *  its caller's wall instead (`derive:sync`'s 25-minute `REFIT_WALL_MS`).
 *  On 2026-11-12 two housekeeping runs on a loaded runner timed out
 *  searchCost / searchForcedPass / evaluateManaCensus pins at 60 s, put
 *  every refit artefact back to HEAD and filed issue #9300 — a slow machine,
 *  not a wrong pin. 10 minutes keeps a hung test inside that wall. */
export const RECORD_PIN_TEST_TIMEOUT_MS = 10 * 60_000;

/** Re-record every pin, in a process that starts AFTER the weights are on
 *  disk (a module graph is read once). */
export const RECORD_PINS_STEP: RefitStep = {
    id: "pins",
    // `-u` takes an optional value: before the paths it swallows the first one.
    argv: [
        ...VITEST_BOT,
        `--testTimeout=${RECORD_PIN_TEST_TIMEOUT_MS}`,
        ...BOT_PIN_TESTS,
        "-u",
    ],
    env: { RECORD_BOT_PINS: "1" },
    onFail: "a pin test failed while recording — a fixture may be half-written",
};

/** The committed weights against the fit of the committed lock, asserting
 *  (issue #13849): the fit step's run, writing nothing, red when a fittable
 *  weight lags past `FIT_REPRODUCTION_TOLERANCE`. A reader of the private
 *  pack, so only where the fit is readable. */
export const WEIGHTS_CHECK_STEP: RefitStep = {
    id: "weights-guard",
    argv: FIT_WRITE_STEP.argv,
    env: { BLADE_FIT: "1", BLADE_FIT_CHECK: "1" },
    onFail: "the committed weights lag the fit of the committed lock — `bun run bot:refit` refits them (on the base, `derive:sync` after each merge)",
};

/** Every pin, asserting. */
export const VERIFY_STEPS: readonly RefitStep[] = [
    {
        id: "pins-guard",
        argv: [...VITEST_BOT, ...BOT_PIN_TESTS],
        env: {},
        onFail: "a pin lags the weights or the search",
    },
];

/**
 * Can this run NOT read the Verdict Lock's pack? Only a GitHub-hosted runner
 * without the read key: the Batch Gate's Bot job and Scheduled Health write
 * the key from a secret GitHub withholds from a fork's PR (ADR 0191 §2). The
 * owner's machines always fit, and fail loudly on a missing key.
 */
export function fitUnreadable(facts: {
    readonly hosted: boolean;
    readonly readKey: boolean;
}): boolean {
    return facts.hosted && !facts.readKey;
}

/**
 * The steps `bot:refit` runs for `args`: `--check` verifies only — the
 * weights against the lock's fit, then the pins; `--derive` writes only — the
 * derived-state writers' mode (issue #7653): a recorded pin is its own
 * assertion, so the verify half would re-run what was just written. The
 * weight fit reads the Verdict Lock's pack and fails loudly when it is
 * unreadable — the refit is the pack's only reader (ADR 0191 §3). `hosted` is
 * `fitUnreadable`'s answer — a hosted runner the read key did not reach (a
 * fork's PR): `--derive` there drops the fit (it would fit the registry alone
 * and write a vector the lock disowns), so the pins are recorded over the
 * committed weights, and `--check` checks the pins alone.
 */
export function refitPlan(
    args: readonly string[],
    opts: { readonly hosted?: boolean } = {}
): readonly RefitStep[] {
    const unknown = args.filter((a) => a !== "--check" && a !== "--derive");
    if (unknown.length > 0) {
        throw new Error(`bot:refit: unknown argument ${unknown.join(" ")}`);
    }
    if (args.includes("--check") && args.includes("--derive"))
        throw new Error("bot:refit: --check and --derive are exclusive");
    if (args.includes("--check"))
        return opts.hosted === true
            ? VERIFY_STEPS
            : [WEIGHTS_CHECK_STEP, ...VERIFY_STEPS];
    if (args.includes("--derive"))
        return opts.hosted === true
            ? [RECORD_PINS_STEP]
            : [FIT_WRITE_STEP, RECORD_PINS_STEP];
    return [FIT_WRITE_STEP, RECORD_PINS_STEP, ...VERIFY_STEPS];
}
