// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.102186,
    manaWeight: 12.019891,
    tappedManaWeight: 11.019891,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.19369,
    colorCoverageWeight: 24.105745,
    flexWeight: 5.939632,
    combatReserveWeight: 6.040889,
    landTempoWeight: 3.031176,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.026875,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.502835,
    graveyardReachFraction: 0.162575,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.695999,
    latentFlashCreatureDiscount: 0.796767,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.760814,
    costTaxWeight: 5.997243,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.735553,
    deploymentLoneDecay: 0.706869,
    latent: Object.freeze({
        damage: 23.072779,
        cardAdvantage: 44.461036,
        lifeSwing: 7.850156,
        boardRemoval: 147.437632,
        ramp: 11.794552,
        evasion: 42.826344,
        tempo: 48.370652,
        disruption: 128.345938,
        recursion: 136.417092,
        tokens: 0.833953,
        pump: 9.033917,
        protection: 60.100711,
        recurrence: 8.06251,
    }),
});
