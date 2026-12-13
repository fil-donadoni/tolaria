// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.212116,
    manaWeight: 12.076311,
    tappedManaWeight: 11.076311,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.16235,
    colorCoverageWeight: 23.775496,
    flexWeight: 5.960229,
    combatReserveWeight: 6.044131,
    landTempoWeight: 3.033532,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.028913,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.503071,
    graveyardReachFraction: 0.163742,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.708401,
    latentFlashCreatureDiscount: 0.794391,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.761522,
    costTaxWeight: 5.973557,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.740577,
    deploymentLoneDecay: 0.740446,
    latent: Object.freeze({
        damage: 22.701546,
        cardAdvantage: 44.403443,
        lifeSwing: 7.802864,
        boardRemoval: 149.670722,
        ramp: 11.80497,
        evasion: 40.139853,
        tempo: 52.261192,
        disruption: 127.588652,
        recursion: 136.04581,
        tokens: 0.851009,
        pump: 8.991906,
        protection: 60,
        recurrence: 8.06739,
    }),
});
