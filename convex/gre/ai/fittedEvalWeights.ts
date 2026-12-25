// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.188863,
    manaWeight: 12.014816,
    tappedManaWeight: 11.014816,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.151511,
    colorCoverageWeight: 23.610461,
    flexWeight: 5.952318,
    combatReserveWeight: 6.041722,
    landTempoWeight: 3.031958,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.02756,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.502902,
    graveyardReachFraction: 0.162905,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.707141,
    latentFlashCreatureDiscount: 0.796562,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.761091,
    costTaxWeight: 5.99472,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.738608,
    deploymentLoneDecay: 0.756176,
    latent: Object.freeze({
        damage: 23.08668,
        cardAdvantage: 44.195919,
        lifeSwing: 7.862707,
        boardRemoval: 138.526429,
        ramp: 11.78118,
        evasion: 40.093881,
        tempo: 52.646131,
        disruption: 127.64892,
        recursion: 136.271142,
        tokens: 0.833785,
        pump: 9.041815,
        protection: 60.095528,
        recurrence: 8.064038,
    }),
});
