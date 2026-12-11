// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.212404,
    manaWeight: 12.076846,
    tappedManaWeight: 11.076846,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.162581,
    colorCoverageWeight: 23.775156,
    flexWeight: 5.960187,
    combatReserveWeight: 6.044198,
    landTempoWeight: 3.033582,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.028956,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.503075,
    graveyardReachFraction: 0.163762,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.708324,
    latentFlashCreatureDiscount: 0.794323,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.761539,
    costTaxWeight: 5.973514,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.740629,
    deploymentLoneDecay: 0.740448,
    latent: Object.freeze({
        damage: 22.702487,
        cardAdvantage: 44.402457,
        lifeSwing: 7.802596,
        boardRemoval: 149.664681,
        ramp: 11.804692,
        evasion: 40.140071,
        tempo: 52.25734,
        disruption: 127.586117,
        recursion: 136.039896,
        tokens: 0.851007,
        pump: 8.991885,
        protection: 60,
        recurrence: 8.067491,
    }),
});
