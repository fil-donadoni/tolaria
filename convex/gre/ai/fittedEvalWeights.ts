// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.105036,
    manaWeight: 12.02295,
    tappedManaWeight: 11.02295,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.194041,
    colorCoverageWeight: 24.114077,
    flexWeight: 5.939304,
    combatReserveWeight: 6.040925,
    landTempoWeight: 3.031306,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.026987,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.502846,
    graveyardReachFraction: 0.162581,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.700249,
    latentFlashCreatureDiscount: 0.796793,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.760859,
    costTaxWeight: 5.99721,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.735922,
    deploymentLoneDecay: 0.716425,
    latent: Object.freeze({
        damage: 23.074674,
        cardAdvantage: 44.400431,
        lifeSwing: 7.875745,
        boardRemoval: 147.333449,
        ramp: 11.792013,
        evasion: 42.830199,
        tempo: 48.308028,
        disruption: 128.235503,
        recursion: 136.384815,
        tokens: 0.834396,
        pump: 9.038757,
        protection: 60.098424,
        recurrence: 8.062697,
    }),
});
