// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.098978,
    manaWeight: 12.012205,
    tappedManaWeight: 11.012205,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.17964,
    colorCoverageWeight: 24.149694,
    flexWeight: 5.93902,
    combatReserveWeight: 6.041839,
    landTempoWeight: 3.031615,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.027251,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.502874,
    graveyardReachFraction: 0.162988,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.690417,
    latentFlashCreatureDiscount: 0.796355,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.760967,
    costTaxWeight: 5.997165,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.738556,
    deploymentLoneDecay: 0.749912,
    latent: Object.freeze({
        damage: 23.081683,
        cardAdvantage: 44.320463,
        lifeSwing: 7.879362,
        boardRemoval: 147.324397,
        ramp: 11.785791,
        evasion: 42.874428,
        tempo: 52.662385,
        disruption: 127.760097,
        recursion: 136.390033,
        tokens: 0.8332,
        pump: 9.038855,
        protection: 60.106446,
        recurrence: 8.0633,
    }),
});
