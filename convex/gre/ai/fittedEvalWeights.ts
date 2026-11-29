// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.239051,
    manaWeight: 12.173566,
    tappedManaWeight: 11.173566,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.203294,
    colorCoverageWeight: 23.917421,
    flexWeight: 5.990699,
    combatReserveWeight: 6.047575,
    landTempoWeight: 3.034832,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.03003,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.503177,
    graveyardReachFraction: 0.165271,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.686735,
    latentFlashCreatureDiscount: 0.859349,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.762001,
    costTaxWeight: 5.972547,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.74463,
    latent: Object.freeze({
        damage: 22.837095,
        cardAdvantage: 44.769106,
        lifeSwing: 7.753778,
        boardRemoval: 159.841431,
        ramp: 11.767818,
        evasion: 40.14799,
        tempo: 52.12482,
        disruption: 134.602952,
        recursion: 136.946059,
        tokens: 0.821807,
        pump: 9.019082,
        protection: 60,
        recurrence: 8.072689,
    }),
});
