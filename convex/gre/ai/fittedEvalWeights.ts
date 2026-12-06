// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.228626,
    manaWeight: 12.086368,
    tappedManaWeight: 11.086368,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.158316,
    colorCoverageWeight: 23.700573,
    flexWeight: 5.959836,
    combatReserveWeight: 6.045572,
    landTempoWeight: 3.034348,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.029618,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.503143,
    graveyardReachFraction: 0.164206,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.696675,
    latentFlashCreatureDiscount: 0.792819,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.761805,
    costTaxWeight: 5.972904,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.741836,
    deploymentLoneDecay: 0.740006,
    latent: Object.freeze({
        damage: 22.721404,
        cardAdvantage: 44.675357,
        lifeSwing: 7.768565,
        boardRemoval: 149.667304,
        ramp: 11.760239,
        evasion: 40.144759,
        tempo: 52.212115,
        disruption: 127.544271,
        recursion: 135.991961,
        tokens: 0.850723,
        pump: 8.990153,
        protection: 60,
        recurrence: 8.069135,
    }),
});
