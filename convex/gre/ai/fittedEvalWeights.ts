// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.187246,
    manaWeight: 12.013304,
    tappedManaWeight: 11.013304,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.152548,
    colorCoverageWeight: 23.60597,
    flexWeight: 5.952525,
    combatReserveWeight: 6.041777,
    landTempoWeight: 3.031913,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.027521,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.502898,
    graveyardReachFraction: 0.162946,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.703385,
    latentFlashCreatureDiscount: 0.79647,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.761075,
    costTaxWeight: 5.994731,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.738436,
    deploymentLoneDecay: 0.750314,
    latent: Object.freeze({
        damage: 23.086031,
        cardAdvantage: 44.203295,
        lifeSwing: 7.887311,
        boardRemoval: 138.558517,
        ramp: 11.782684,
        evasion: 40.097249,
        tempo: 52.646878,
        disruption: 127.715089,
        recursion: 136.296968,
        tokens: 0.833423,
        pump: 9.045303,
        protection: 60.097898,
        recurrence: 8.063876,
    }),
});
