// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.21643,
    manaWeight: 12.087003,
    tappedManaWeight: 11.087003,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.200648,
    colorCoverageWeight: 23.843745,
    flexWeight: 5.960269,
    combatReserveWeight: 6.044055,
    landTempoWeight: 3.033483,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.02887,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.503067,
    graveyardReachFraction: 0.163715,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.709015,
    latentFlashCreatureDiscount: 0.794476,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.7615,
    costTaxWeight: 5.973596,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.740518,
    deploymentLoneDecay: 0.740858,
    latent: Object.freeze({
        damage: 22.682272,
        cardAdvantage: 44.404988,
        lifeSwing: 7.801506,
        boardRemoval: 149.68647,
        ramp: 11.805168,
        evasion: 40.13956,
        tempo: 52.264403,
        disruption: 127.58888,
        recursion: 136.049041,
        tokens: 0.851033,
        pump: 8.992028,
        protection: 60,
        recurrence: 8.067294,
    }),
});
