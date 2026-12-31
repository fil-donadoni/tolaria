// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.102303,
    manaWeight: 12.020315,
    tappedManaWeight: 11.020315,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.193957,
    colorCoverageWeight: 24.105894,
    flexWeight: 5.939567,
    combatReserveWeight: 6.040945,
    landTempoWeight: 3.031219,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.026912,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.502838,
    graveyardReachFraction: 0.162592,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.695934,
    latentFlashCreatureDiscount: 0.796706,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.760829,
    costTaxWeight: 5.997237,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.735596,
    deploymentLoneDecay: 0.706874,
    latent: Object.freeze({
        damage: 23.074103,
        cardAdvantage: 44.460202,
        lifeSwing: 7.849965,
        boardRemoval: 147.430597,
        ramp: 11.794276,
        evasion: 42.830334,
        tempo: 48.362077,
        disruption: 128.34426,
        recursion: 136.412113,
        tokens: 0.833929,
        pump: 9.033961,
        protection: 60.100915,
        recurrence: 8.062597,
    }),
});
