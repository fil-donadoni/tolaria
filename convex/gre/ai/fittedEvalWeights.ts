// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.220424,
    manaWeight: 12.17635,
    tappedManaWeight: 11.17635,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.094174,
    colorCoverageWeight: 23.920268,
    flexWeight: 5.990614,
    combatReserveWeight: 6.047795,
    landTempoWeight: 3.035,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.030169,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.503193,
    graveyardReachFraction: 0.16533,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.686478,
    latentFlashCreatureDiscount: 0.859356,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.762057,
    costTaxWeight: 5.972425,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.744809,
    latent: Object.freeze({
        damage: 22.840704,
        cardAdvantage: 44.769973,
        lifeSwing: 7.752684,
        boardRemoval: 159.814219,
        ramp: 11.766702,
        evasion: 40.148745,
        tempo: 52.112238,
        disruption: 134.622512,
        recursion: 136.930427,
        tokens: 0.821673,
        pump: 9.019101,
        protection: 60,
        recurrence: 8.072988,
    }),
});
