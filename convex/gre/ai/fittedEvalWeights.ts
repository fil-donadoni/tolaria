// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.18767,
    manaWeight: 12.01556,
    tappedManaWeight: 11.01556,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.155095,
    colorCoverageWeight: 23.609524,
    flexWeight: 5.952876,
    combatReserveWeight: 6.041819,
    landTempoWeight: 3.032049,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.027639,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.50291,
    graveyardReachFraction: 0.162928,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.707799,
    latentFlashCreatureDiscount: 0.796508,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.761123,
    costTaxWeight: 5.995048,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.738684,
    deploymentLoneDecay: 0.75629,
    latent: Object.freeze({
        damage: 23.089453,
        cardAdvantage: 44.212845,
        lifeSwing: 7.861716,
        boardRemoval: 139.76092,
        ramp: 11.78063,
        evasion: 40.13369,
        tempo: 52.640022,
        disruption: 127.457931,
        recursion: 136.256019,
        tokens: 0.833981,
        pump: 9.041581,
        protection: 60.095409,
        recurrence: 8.064226,
    }),
});
