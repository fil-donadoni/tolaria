// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.107462,
    manaWeight: 12.032306,
    tappedManaWeight: 11.032306,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.203672,
    colorCoverageWeight: 24.137261,
    flexWeight: 5.939336,
    combatReserveWeight: 6.041548,
    landTempoWeight: 3.031437,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.027099,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.502858,
    graveyardReachFraction: 0.162886,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.693128,
    latentFlashCreatureDiscount: 0.796619,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.760905,
    costTaxWeight: 5.997189,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.737827,
    deploymentLoneDecay: 0.739195,
    latent: Object.freeze({
        damage: 23.077142,
        cardAdvantage: 44.34742,
        lifeSwing: 7.878416,
        boardRemoval: 147.351446,
        ramp: 11.788353,
        evasion: 42.854128,
        tempo: 52.676269,
        disruption: 127.915521,
        recursion: 136.398308,
        tokens: 0.833577,
        pump: 9.038657,
        protection: 60.103808,
        recurrence: 8.062951,
    }),
});
