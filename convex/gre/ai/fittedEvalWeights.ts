// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 4.876839,
    manaWeight: 11.847298,
    tappedManaWeight: 10.847298,
    finiteManaUseWeight: 4.001298,
    manaDevWeight: 10.605882,
    colorCoverageWeight: 24.51906,
    flexWeight: 5.899393,
    combatReserveWeight: 6.019452,
    landTempoWeight: 3.017914,
    deckingWeight: 1.59091,
    poisonWeight: 2.006722,
    energyWeight: 6.010725,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.501607,
    graveyardReachFraction: 0.167631,
    recoverableSweepFraction: 0.81205,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.893095,
    latentFlashCreatureDiscount: 0.834151,
    cannotAttackShare: 0.780357,
    cannotBlockShare: 0.778875,
    costTaxWeight: 6.001811,
    costTaxLibraryWeight: 5.996409,
    deploymentDelayDecay: 0.652253,
    deploymentLoneDecay: 0.601289,
    latent: Object.freeze({
        damage: 23.700307,
        cardAdvantage: 32.274767,
        lifeSwing: 7.989003,
        boardRemoval: 128.127078,
        ramp: 11.761674,
        evasion: 40.261529,
        tempo: 60.054062,
        disruption: 122.046075,
        recursion: 146.270475,
        tokens: 0.900374,
        pump: 8.966369,
        protection: 62.563556,
        recurrence: 8.620547,
    }),
});
