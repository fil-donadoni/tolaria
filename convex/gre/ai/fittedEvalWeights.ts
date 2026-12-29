// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.105278,
    manaWeight: 12.023806,
    tappedManaWeight: 11.023806,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.194574,
    colorCoverageWeight: 24.114362,
    flexWeight: 5.939171,
    combatReserveWeight: 6.041039,
    landTempoWeight: 3.031393,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.027062,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.502854,
    graveyardReachFraction: 0.162614,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.70012,
    latentFlashCreatureDiscount: 0.796671,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.76089,
    costTaxWeight: 5.997198,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.736008,
    deploymentLoneDecay: 0.71642,
    latent: Object.freeze({
        damage: 23.077342,
        cardAdvantage: 44.398755,
        lifeSwing: 7.875405,
        boardRemoval: 147.319368,
        ramp: 11.791454,
        evasion: 42.838232,
        tempo: 48.290697,
        disruption: 128.232046,
        recursion: 136.374711,
        tokens: 0.83435,
        pump: 9.038855,
        protection: 60.098827,
        recurrence: 8.062872,
    }),
});
