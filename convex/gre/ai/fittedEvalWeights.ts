// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.102704,
    manaWeight: 12.02045,
    tappedManaWeight: 11.02045,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.194226,
    colorCoverageWeight: 24.106008,
    flexWeight: 5.939675,
    combatReserveWeight: 6.040961,
    landTempoWeight: 3.031219,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.026912,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.502838,
    graveyardReachFraction: 0.162604,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.695204,
    latentFlashCreatureDiscount: 0.796703,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.760829,
    costTaxWeight: 5.997222,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.73562,
    deploymentLoneDecay: 0.706986,
    latent: Object.freeze({
        damage: 23.073815,
        cardAdvantage: 44.414475,
        lifeSwing: 7.849957,
        boardRemoval: 147.379935,
        ramp: 11.794352,
        evasion: 42.831751,
        tempo: 48.360025,
        disruption: 128.342594,
        recursion: 136.416753,
        tokens: 0.833843,
        pump: 9.033876,
        protection: 60.101392,
        recurrence: 8.062596,
    }),
});
