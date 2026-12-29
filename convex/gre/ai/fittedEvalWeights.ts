// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.098751,
    manaWeight: 12.011365,
    tappedManaWeight: 11.011365,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.179139,
    colorCoverageWeight: 24.149292,
    flexWeight: 5.939153,
    combatReserveWeight: 6.041722,
    landTempoWeight: 3.031526,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.027175,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.502866,
    graveyardReachFraction: 0.162953,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.690552,
    latentFlashCreatureDiscount: 0.796478,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.760935,
    costTaxWeight: 5.997177,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.738461,
    deploymentLoneDecay: 0.749896,
    latent: Object.freeze({
        damage: 23.078988,
        cardAdvantage: 44.322386,
        lifeSwing: 7.879691,
        boardRemoval: 147.338521,
        ramp: 11.786371,
        evasion: 42.866232,
        tempo: 52.668854,
        disruption: 127.764973,
        recursion: 136.400167,
        tokens: 0.83325,
        pump: 9.038757,
        protection: 60.106013,
        recurrence: 8.063122,
    }),
});
