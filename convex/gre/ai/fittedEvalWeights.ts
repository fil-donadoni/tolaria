// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.255643,
    manaWeight: 12.184196,
    tappedManaWeight: 11.184196,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.207649,
    colorCoverageWeight: 23.913079,
    flexWeight: 5.991168,
    combatReserveWeight: 6.04871,
    landTempoWeight: 3.035658,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.030742,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.50325,
    graveyardReachFraction: 0.165606,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.685738,
    latentFlashCreatureDiscount: 0.859517,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.762288,
    costTaxWeight: 5.971892,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.745545,
    latent: Object.freeze({
        damage: 22.85463,
        cardAdvantage: 44.762764,
        lifeSwing: 7.748312,
        boardRemoval: 159.853517,
        ramp: 11.762274,
        evasion: 40.151604,
        tempo: 52.06066,
        disruption: 134.708035,
        recursion: 136.869373,
        tokens: 0.821119,
        pump: 9.019379,
        protection: 60,
        recurrence: 8.074219,
    }),
});
