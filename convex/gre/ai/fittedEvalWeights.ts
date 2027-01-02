// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 4.874604,
    manaWeight: 11.847474,
    tappedManaWeight: 10.847474,
    finiteManaUseWeight: 4.001306,
    manaDevWeight: 10.626496,
    colorCoverageWeight: 24.539683,
    flexWeight: 5.900399,
    combatReserveWeight: 6.019512,
    landTempoWeight: 3.017914,
    deckingWeight: 1.59078,
    poisonWeight: 2.006722,
    energyWeight: 6.010725,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.501607,
    graveyardReachFraction: 0.167711,
    recoverableSweepFraction: 0.811991,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.890822,
    latentFlashCreatureDiscount: 0.834002,
    cannotAttackShare: 0.780355,
    cannotBlockShare: 0.778876,
    costTaxWeight: 6.001792,
    costTaxLibraryWeight: 5.9964,
    deploymentDelayDecay: 0.652613,
    deploymentLoneDecay: 0.601591,
    latent: Object.freeze({
        damage: 23.697461,
        cardAdvantage: 32.002898,
        lifeSwing: 7.98537,
        boardRemoval: 127.802846,
        ramp: 11.766848,
        evasion: 40.265045,
        tempo: 60.690476,
        disruption: 122.027179,
        recursion: 147.425802,
        tokens: 0.900455,
        pump: 8.968193,
        protection: 62.556826,
        recurrence: 8.62131,
    }),
});
