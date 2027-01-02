// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 4.872443,
    manaWeight: 11.846684,
    tappedManaWeight: 10.846684,
    finiteManaUseWeight: 4.001306,
    manaDevWeight: 10.62669,
    colorCoverageWeight: 24.514772,
    flexWeight: 5.897211,
    combatReserveWeight: 6.019513,
    landTempoWeight: 3.017914,
    deckingWeight: 1.590777,
    poisonWeight: 2.006722,
    energyWeight: 6.010725,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.501608,
    graveyardReachFraction: 0.16771,
    recoverableSweepFraction: 0.811986,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.890951,
    latentFlashCreatureDiscount: 0.834004,
    cannotAttackShare: 0.780355,
    cannotBlockShare: 0.778876,
    costTaxWeight: 6.000203,
    costTaxLibraryWeight: 5.996399,
    deploymentDelayDecay: 0.652359,
    deploymentLoneDecay: 0.601573,
    manaSetWeight: 12,
    manaSetDecay: 0.65,
    latent: Object.freeze({
        damage: 23.69738,
        cardAdvantage: 32.002488,
        lifeSwing: 7.985271,
        boardRemoval: 127.803204,
        ramp: 11.766816,
        evasion: 40.264943,
        tempo: 60.690254,
        disruption: 122.028332,
        recursion: 147.425511,
        tokens: 0.900454,
        pump: 8.9846,
        protection: 62.556643,
        recurrence: 8.621597,
    }),
});
