// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.095722,
    manaWeight: 12.011631,
    tappedManaWeight: 11.011631,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.175575,
    colorCoverageWeight: 24.148834,
    flexWeight: 5.938661,
    combatReserveWeight: 6.041709,
    landTempoWeight: 3.031704,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.027328,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.502882,
    graveyardReachFraction: 0.162906,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.699137,
    latentFlashCreatureDiscount: 0.796499,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.760998,
    costTaxWeight: 5.997154,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.738359,
    deploymentLoneDecay: 0.75019,
    latent: Object.freeze({
        damage: 23.083462,
        cardAdvantage: 44.32815,
        lifeSwing: 7.881715,
        boardRemoval: 147.251957,
        ramp: 11.784444,
        evasion: 43.186513,
        tempo: 52.661247,
        disruption: 127.786686,
        recursion: 136.336984,
        tokens: 0.834126,
        pump: 9.040312,
        protection: 60.101033,
        recurrence: 8.063471,
    }),
});
