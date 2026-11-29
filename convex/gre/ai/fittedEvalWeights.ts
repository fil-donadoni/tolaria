// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.248746,
    manaWeight: 12.171595,
    tappedManaWeight: 11.171595,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.202254,
    colorCoverageWeight: 23.884434,
    flexWeight: 5.975009,
    combatReserveWeight: 6.047431,
    landTempoWeight: 3.034669,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.029891,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.503163,
    graveyardReachFraction: 0.165162,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.686209,
    latentFlashCreatureDiscount: 0.797224,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.761944,
    costTaxWeight: 5.972668,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.742879,
    latent: Object.freeze({
        damage: 22.827259,
        cardAdvantage: 44.867469,
        lifeSwing: 7.75459,
        boardRemoval: 159.860618,
        ramp: 11.777232,
        evasion: 40.147354,
        tempo: 52.131529,
        disruption: 125.05976,
        recursion: 136.965301,
        tokens: 0.819306,
        pump: 9.021136,
        protection: 60,
        recurrence: 8.072443,
    }),
});
