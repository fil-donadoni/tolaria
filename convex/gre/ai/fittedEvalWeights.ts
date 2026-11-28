// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.236655,
    manaWeight: 12.18711,
    tappedManaWeight: 11.18711,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.096069,
    colorCoverageWeight: 23.916043,
    flexWeight: 5.991081,
    combatReserveWeight: 6.048941,
    landTempoWeight: 3.035835,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.030889,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.503266,
    graveyardReachFraction: 0.165667,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.685476,
    latentFlashCreatureDiscount: 0.859525,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.762347,
    costTaxWeight: 5.971764,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.745732,
    latent: Object.freeze({
        damage: 22.858392,
        cardAdvantage: 44.763659,
        lifeSwing: 7.74717,
        boardRemoval: 159.825433,
        ramp: 11.761105,
        evasion: 40.152396,
        tempo: 52.0475,
        disruption: 134.7285,
        recursion: 136.852932,
        tokens: 0.820979,
        pump: 9.019398,
        protection: 60,
        recurrence: 8.07453,
    }),
});
