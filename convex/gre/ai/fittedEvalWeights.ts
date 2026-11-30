// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.248394,
    manaWeight: 12.170903,
    tappedManaWeight: 11.170903,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.201964,
    colorCoverageWeight: 23.884568,
    flexWeight: 5.975039,
    combatReserveWeight: 6.047358,
    landTempoWeight: 3.034616,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.029845,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.503158,
    graveyardReachFraction: 0.16514,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.686278,
    latentFlashCreatureDiscount: 0.797282,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.761925,
    costTaxWeight: 5.97271,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.742824,
    latent: Object.freeze({
        damage: 22.826135,
        cardAdvantage: 44.867626,
        lifeSwing: 7.754944,
        boardRemoval: 159.860176,
        ramp: 11.777566,
        evasion: 40.14712,
        tempo: 52.135685,
        disruption: 125.066054,
        recursion: 136.970247,
        tokens: 0.819357,
        pump: 9.021111,
        protection: 60,
        recurrence: 8.072344,
    }),
});
