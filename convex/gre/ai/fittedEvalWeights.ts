// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.247693,
    manaWeight: 12.169526,
    tappedManaWeight: 11.169526,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.201387,
    colorCoverageWeight: 23.884834,
    flexWeight: 5.975099,
    combatReserveWeight: 6.047212,
    landTempoWeight: 3.03451,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.029754,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.503149,
    graveyardReachFraction: 0.165097,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.686415,
    latentFlashCreatureDiscount: 0.797398,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.761888,
    costTaxWeight: 5.972794,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.742713,
    latent: Object.freeze({
        damage: 22.823897,
        cardAdvantage: 44.867939,
        lifeSwing: 7.75565,
        boardRemoval: 159.859296,
        ramp: 11.77823,
        evasion: 40.146653,
        tempo: 52.14396,
        disruption: 125.078594,
        recursion: 136.980088,
        tokens: 0.819457,
        pump: 9.021061,
        protection: 60,
        recurrence: 8.072146,
    }),
});
