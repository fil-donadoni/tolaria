// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.211533,
    manaWeight: 12.078281,
    tappedManaWeight: 11.078281,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.154957,
    colorCoverageWeight: 23.776451,
    flexWeight: 5.9603,
    combatReserveWeight: 6.044508,
    landTempoWeight: 3.033633,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.028999,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.50308,
    graveyardReachFraction: 0.163882,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.701048,
    latentFlashCreatureDiscount: 0.79389,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.761558,
    costTaxWeight: 5.973501,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.74096,
    deploymentLoneDecay: 0.740094,
    latent: Object.freeze({
        damage: 22.706903,
        cardAdvantage: 44.681322,
        lifeSwing: 7.801352,
        boardRemoval: 149.722433,
        ramp: 11.804824,
        evasion: 40.141207,
        tempo: 52.262859,
        disruption: 127.576326,
        recursion: 136.062114,
        tokens: 0.850866,
        pump: 8.990958,
        protection: 60,
        recurrence: 8.067595,
    }),
});
