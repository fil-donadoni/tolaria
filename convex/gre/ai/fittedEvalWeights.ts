// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.187948,
    manaWeight: 12.015254,
    tappedManaWeight: 11.015254,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.155362,
    colorCoverageWeight: 23.610377,
    flexWeight: 5.95291,
    combatReserveWeight: 6.041786,
    landTempoWeight: 3.032003,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.0276,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.502906,
    graveyardReachFraction: 0.162923,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.706924,
    latentFlashCreatureDiscount: 0.796486,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.761107,
    costTaxWeight: 5.995059,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.738662,
    deploymentLoneDecay: 0.75617,
    latent: Object.freeze({
        damage: 23.088176,
        cardAdvantage: 44.212049,
        lifeSwing: 7.861782,
        boardRemoval: 139.779681,
        ramp: 11.780876,
        evasion: 40.094198,
        tempo: 52.642751,
        disruption: 127.644953,
        recursion: 136.265991,
        tokens: 0.833902,
        pump: 9.041405,
        protection: 60.095836,
        recurrence: 8.064135,
    }),
});
