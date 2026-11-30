// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.256275,
    manaWeight: 12.168822,
    tappedManaWeight: 11.168822,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.201439,
    colorCoverageWeight: 23.860354,
    flexWeight: 5.949674,
    combatReserveWeight: 6.04694,
    landTempoWeight: 3.034455,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.029708,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.503145,
    graveyardReachFraction: 0.165264,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.677177,
    latentFlashCreatureDiscount: 0.767286,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.761867,
    costTaxWeight: 5.972961,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.764608,
    latent: Object.freeze({
        damage: 22.810926,
        cardAdvantage: 44.336177,
        lifeSwing: 7.754936,
        boardRemoval: 160.069544,
        ramp: 11.734136,
        evasion: 40.147742,
        tempo: 52.251833,
        disruption: 125.56814,
        recursion: 137.051493,
        tokens: 0.878985,
        pump: 8.968589,
        protection: 60,
        recurrence: 8.072161,
    }),
});
