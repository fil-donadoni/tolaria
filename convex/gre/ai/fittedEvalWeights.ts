// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.187934,
    manaWeight: 12.0132,
    tappedManaWeight: 11.0132,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.149118,
    colorCoverageWeight: 23.609198,
    flexWeight: 5.952838,
    combatReserveWeight: 6.041878,
    landTempoWeight: 3.032095,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.027678,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.502914,
    graveyardReachFraction: 0.162952,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.707741,
    latentFlashCreatureDiscount: 0.796447,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.761139,
    costTaxWeight: 5.995037,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.738732,
    deploymentLoneDecay: 0.756295,
    latent: Object.freeze({
        damage: 23.090834,
        cardAdvantage: 44.211615,
        lifeSwing: 7.861542,
        boardRemoval: 139.746889,
        ramp: 11.780327,
        evasion: 40.133887,
        tempo: 52.636702,
        disruption: 127.455253,
        recursion: 136.250374,
        tokens: 0.833953,
        pump: 9.041637,
        protection: 60.095631,
        recurrence: 8.064318,
    }),
});
