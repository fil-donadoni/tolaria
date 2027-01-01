// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 4.873175,
    manaWeight: 11.857209,
    tappedManaWeight: 10.857209,
    finiteManaUseWeight: 4.001306,
    manaDevWeight: 10.606978,
    colorCoverageWeight: 24.522764,
    flexWeight: 5.899548,
    combatReserveWeight: 6.01964,
    landTempoWeight: 3.017971,
    deckingWeight: 1.591163,
    poisonWeight: 2.006743,
    energyWeight: 6.010759,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.501612,
    graveyardReachFraction: 0.167684,
    recoverableSweepFraction: 0.811697,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.891805,
    latentFlashCreatureDiscount: 0.833847,
    cannotAttackShare: 0.780446,
    cannotBlockShare: 0.778965,
    costTaxWeight: 6.001056,
    costTaxLibraryWeight: 5.996349,
    deploymentDelayDecay: 0.642419,
    deploymentLoneDecay: 0.602077,
    latent: Object.freeze({
        damage: 23.701608,
        cardAdvantage: 32.250476,
        lifeSwing: 7.989837,
        boardRemoval: 127.975995,
        ramp: 11.759705,
        evasion: 40.252696,
        tempo: 60.090763,
        disruption: 122.008608,
        recursion: 146.281136,
        tokens: 0.900479,
        pump: 8.965866,
        protection: 62.580142,
        recurrence: 8.620012,
    }),
});
