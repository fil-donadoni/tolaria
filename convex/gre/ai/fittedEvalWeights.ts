// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.211819,
    manaWeight: 12.078822,
    tappedManaWeight: 11.078822,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.155163,
    colorCoverageWeight: 23.776113,
    flexWeight: 5.960259,
    combatReserveWeight: 6.044576,
    landTempoWeight: 3.033683,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.029043,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.503084,
    graveyardReachFraction: 0.163902,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.700964,
    latentFlashCreatureDiscount: 0.793821,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.761575,
    costTaxWeight: 5.973459,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.741014,
    deploymentLoneDecay: 0.740095,
    latent: Object.freeze({
        damage: 22.707858,
        cardAdvantage: 44.68087,
        lifeSwing: 7.80108,
        boardRemoval: 149.716504,
        ramp: 11.804545,
        evasion: 40.141428,
        tempo: 52.259009,
        disruption: 127.573759,
        recursion: 136.056222,
        tokens: 0.850863,
        pump: 8.990935,
        protection: 60,
        recurrence: 8.067697,
    }),
});
