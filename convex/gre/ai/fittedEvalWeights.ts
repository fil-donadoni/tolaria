// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.249937,
    manaWeight: 12.16871,
    tappedManaWeight: 11.16871,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.128354,
    colorCoverageWeight: 23.890459,
    flexWeight: 5.976145,
    combatReserveWeight: 6.047291,
    landTempoWeight: 3.034462,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.029708,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.503141,
    graveyardReachFraction: 0.165163,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.681672,
    latentFlashCreatureDiscount: 0.797603,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.761881,
    costTaxWeight: 5.972863,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.742571,
    latent: Object.freeze({
        damage: 22.862506,
        cardAdvantage: 44.877024,
        lifeSwing: 7.755114,
        boardRemoval: 159.911408,
        ramp: 11.733343,
        evasion: 40.147043,
        tempo: 52.153852,
        disruption: 125.08792,
        recursion: 137.011232,
        tokens: 0.828588,
        pump: 9.020641,
        protection: 60,
        recurrence: 8.071717,
    }),
});
