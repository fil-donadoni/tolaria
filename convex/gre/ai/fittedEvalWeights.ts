// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.229093,
    manaWeight: 12.188323,
    tappedManaWeight: 11.188323,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.096,
    colorCoverageWeight: 23.921022,
    flexWeight: 5.991257,
    combatReserveWeight: 6.049147,
    landTempoWeight: 3.035892,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.030938,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.503272,
    graveyardReachFraction: 0.165763,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.681643,
    latentFlashCreatureDiscount: 0.859393,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.762366,
    costTaxWeight: 5.971736,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.745883,
    latent: Object.freeze({
        damage: 22.859923,
        cardAdvantage: 44.763158,
        lifeSwing: 7.746176,
        boardRemoval: 159.847509,
        ramp: 11.760712,
        evasion: 40,
        tempo: 52.048449,
        disruption: 134.73529,
        recursion: 136.868373,
        tokens: 0.820756,
        pump: 8.987952,
        protection: 60,
        recurrence: 8.074635,
    }),
});
