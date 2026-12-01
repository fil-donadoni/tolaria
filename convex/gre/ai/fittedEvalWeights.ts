// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.260349,
    manaWeight: 12.161436,
    tappedManaWeight: 11.161436,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.170144,
    colorCoverageWeight: 23.903451,
    flexWeight: 5.982978,
    combatReserveWeight: 6.046781,
    landTempoWeight: 3.03446,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.029708,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.503144,
    graveyardReachFraction: 0.164818,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.663783,
    latentFlashCreatureDiscount: 0.796438,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.761869,
    costTaxWeight: 5.972359,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.738706,
    latent: Object.freeze({
        damage: 22.81888,
        cardAdvantage: 44.786785,
        lifeSwing: 7.71525,
        boardRemoval: 148.702138,
        ramp: 11.729024,
        evasion: 40.149318,
        tempo: 52.17791,
        disruption: 124.721698,
        recursion: 136.136858,
        tokens: 0.826576,
        pump: 9.03496,
        protection: 60,
        recurrence: 8.06006,
    }),
});
