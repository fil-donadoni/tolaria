// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.094109,
    manaWeight: 12.011989,
    tappedManaWeight: 11.011989,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.174497,
    colorCoverageWeight: 24.148885,
    flexWeight: 5.938445,
    combatReserveWeight: 6.041741,
    landTempoWeight: 3.031793,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.027405,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.50289,
    graveyardReachFraction: 0.162901,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.702063,
    latentFlashCreatureDiscount: 0.796468,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.761029,
    costTaxWeight: 5.997143,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.738352,
    deploymentLoneDecay: 0.750296,
    latent: Object.freeze({
        damage: 23.085862,
        cardAdvantage: 44.329597,
        lifeSwing: 7.882319,
        boardRemoval: 147.218468,
        ramp: 11.783591,
        evasion: 43.192867,
        tempo: 52.656585,
        disruption: 127.79048,
        recursion: 136.31174,
        tokens: 0.834416,
        pump: 9.040897,
        protection: 60.09943,
        recurrence: 8.063647,
    }),
});
