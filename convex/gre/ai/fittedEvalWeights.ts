// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.261778,
    manaWeight: 12.161032,
    tappedManaWeight: 11.161032,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.169695,
    colorCoverageWeight: 23.907126,
    flexWeight: 5.986916,
    combatReserveWeight: 6.046803,
    landTempoWeight: 3.034408,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.029663,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.503139,
    graveyardReachFraction: 0.164847,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.660815,
    latentFlashCreatureDiscount: 0.796397,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.761851,
    costTaxWeight: 5.972412,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.738719,
    latent: Object.freeze({
        damage: 22.817912,
        cardAdvantage: 44.786928,
        lifeSwing: 7.715186,
        boardRemoval: 148.724921,
        ramp: 11.729828,
        evasion: 40.149474,
        tempo: 52.185974,
        disruption: 124.729021,
        recursion: 136.158367,
        tokens: 0.826498,
        pump: 9.034521,
        protection: 60,
        recurrence: 8.059979,
    }),
});
