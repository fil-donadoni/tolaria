// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.24983,
    manaWeight: 12.169333,
    tappedManaWeight: 11.169333,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.200687,
    colorCoverageWeight: 23.891191,
    flexWeight: 5.975432,
    combatReserveWeight: 6.047302,
    landTempoWeight: 3.034458,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.029708,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.503144,
    graveyardReachFraction: 0.165168,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.681568,
    latentFlashCreatureDiscount: 0.797286,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.76187,
    costTaxWeight: 5.97285,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.742779,
    latent: Object.freeze({
        damage: 22.823132,
        cardAdvantage: 44.868549,
        lifeSwing: 7.755193,
        boardRemoval: 159.893515,
        ramp: 11.733366,
        evasion: 40.147057,
        tempo: 52.154881,
        disruption: 125.090767,
        recursion: 137.01195,
        tokens: 0.819295,
        pump: 9.020362,
        protection: 60,
        recurrence: 8.072048,
    }),
});
