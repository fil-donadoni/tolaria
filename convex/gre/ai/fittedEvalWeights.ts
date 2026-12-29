// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.105157,
    manaWeight: 12.023378,
    tappedManaWeight: 11.023378,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.194307,
    colorCoverageWeight: 24.114219,
    flexWeight: 5.939238,
    combatReserveWeight: 6.040982,
    landTempoWeight: 3.031349,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.027024,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.50285,
    graveyardReachFraction: 0.162597,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.700185,
    latentFlashCreatureDiscount: 0.796732,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.760875,
    costTaxWeight: 5.997204,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.735965,
    deploymentLoneDecay: 0.716422,
    latent: Object.freeze({
        damage: 23.076007,
        cardAdvantage: 44.399594,
        lifeSwing: 7.875575,
        boardRemoval: 147.326412,
        ramp: 11.791734,
        evasion: 42.83421,
        tempo: 48.299374,
        disruption: 128.233776,
        recursion: 136.37977,
        tokens: 0.834373,
        pump: 9.038806,
        protection: 60.098625,
        recurrence: 8.062784,
    }),
});
