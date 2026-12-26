// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.098864,
    manaWeight: 12.011785,
    tappedManaWeight: 11.011785,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.179389,
    colorCoverageWeight: 24.149492,
    flexWeight: 5.939086,
    combatReserveWeight: 6.041781,
    landTempoWeight: 3.03157,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.027213,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.50287,
    graveyardReachFraction: 0.16297,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.690485,
    latentFlashCreatureDiscount: 0.796417,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.760951,
    costTaxWeight: 5.997171,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.738509,
    deploymentLoneDecay: 0.749904,
    latent: Object.freeze({
        damage: 23.080334,
        cardAdvantage: 44.321426,
        lifeSwing: 7.879527,
        boardRemoval: 147.331463,
        ramp: 11.786081,
        evasion: 42.870324,
        tempo: 52.665624,
        disruption: 127.762538,
        recursion: 136.395108,
        tokens: 0.833225,
        pump: 9.038806,
        protection: 60.106229,
        recurrence: 8.063211,
    }),
});
