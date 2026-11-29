// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.220745,
    manaWeight: 12.177062,
    tappedManaWeight: 11.177062,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.09433,
    colorCoverageWeight: 23.916779,
    flexWeight: 5.991266,
    combatReserveWeight: 6.047869,
    landTempoWeight: 3.035055,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.030216,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.503198,
    graveyardReachFraction: 0.165352,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.686411,
    latentFlashCreatureDiscount: 0.859364,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.762076,
    costTaxWeight: 5.972383,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.744869,
    latent: Object.freeze({
        damage: 22.841858,
        cardAdvantage: 44.769546,
        lifeSwing: 7.752324,
        boardRemoval: 159.814234,
        ramp: 11.766333,
        evasion: 40.148985,
        tempo: 52.108013,
        disruption: 134.629362,
        recursion: 136.925343,
        tokens: 0.821628,
        pump: 9.019121,
        protection: 60,
        recurrence: 8.073089,
    }),
});
