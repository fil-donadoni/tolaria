// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.189538,
    manaWeight: 12.014242,
    tappedManaWeight: 11.014242,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.146478,
    colorCoverageWeight: 23.606072,
    flexWeight: 5.952336,
    combatReserveWeight: 6.041974,
    landTempoWeight: 3.032325,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.027877,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.502934,
    graveyardReachFraction: 0.162939,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.714695,
    latentFlashCreatureDiscount: 0.796348,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.76122,
    costTaxWeight: 5.995002,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.73875,
    deploymentLoneDecay: 0.756864,
    latent: Object.freeze({
        damage: 23.097366,
        cardAdvantage: 44.264978,
        lifeSwing: 7.86145,
        boardRemoval: 139.705417,
        ramp: 11.778105,
        evasion: 40.133993,
        tempo: 52.624458,
        disruption: 127.429988,
        recursion: 136.186266,
        tokens: 0.834647,
        pump: 9.04287,
        protection: 60.091721,
        recurrence: 8.064778,
    }),
});
