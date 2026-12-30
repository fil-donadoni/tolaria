// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.102941,
    manaWeight: 12.0213,
    tappedManaWeight: 11.0213,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.19476,
    colorCoverageWeight: 24.106306,
    flexWeight: 5.939543,
    combatReserveWeight: 6.041074,
    landTempoWeight: 3.031305,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.026987,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.502846,
    graveyardReachFraction: 0.162637,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.695075,
    latentFlashCreatureDiscount: 0.796581,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.76086,
    costTaxWeight: 5.99721,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.735705,
    deploymentLoneDecay: 0.706995,
    latent: Object.freeze({
        damage: 23.076474,
        cardAdvantage: 44.412814,
        lifeSwing: 7.849574,
        boardRemoval: 147.365922,
        ramp: 11.793798,
        evasion: 42.839765,
        tempo: 48.342807,
        disruption: 128.339232,
        recursion: 136.406756,
        tokens: 0.833795,
        pump: 9.033965,
        protection: 60.101802,
        recurrence: 8.062771,
    }),
});
