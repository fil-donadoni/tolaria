// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.103059,
    manaWeight: 12.021727,
    tappedManaWeight: 11.021727,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.195029,
    colorCoverageWeight: 24.106455,
    flexWeight: 5.939477,
    combatReserveWeight: 6.041131,
    landTempoWeight: 3.031349,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.027024,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.50285,
    graveyardReachFraction: 0.162653,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.69501,
    latentFlashCreatureDiscount: 0.79652,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.760875,
    costTaxWeight: 5.997204,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.735748,
    deploymentLoneDecay: 0.706999,
    latent: Object.freeze({
        damage: 23.077808,
        cardAdvantage: 44.41198,
        lifeSwing: 7.849382,
        boardRemoval: 147.358904,
        ramp: 11.793521,
        evasion: 42.843789,
        tempo: 48.334165,
        disruption: 128.337545,
        recursion: 136.401736,
        tokens: 0.833771,
        pump: 9.034009,
        protection: 60.102008,
        recurrence: 8.062858,
    }),
});
