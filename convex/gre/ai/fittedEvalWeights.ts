// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.218198,
    manaWeight: 12.080195,
    tappedManaWeight: 11.080195,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.155598,
    colorCoverageWeight: 23.775544,
    flexWeight: 5.960275,
    combatReserveWeight: 6.044809,
    landTempoWeight: 3.033784,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.02913,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.503093,
    graveyardReachFraction: 0.16396,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.697582,
    latentFlashCreatureDiscount: 0.793579,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.76161,
    costTaxWeight: 5.973384,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.741243,
    deploymentLoneDecay: 0.739997,
    latent: Object.freeze({
        damage: 22.711519,
        cardAdvantage: 44.682214,
        lifeSwing: 7.7198,
        boardRemoval: 149.734885,
        ramp: 11.804068,
        evasion: 40.142274,
        tempo: 52.255448,
        disruption: 127.57143,
        recursion: 136.053076,
        tokens: 0.850664,
        pump: 8.990436,
        protection: 60,
        recurrence: 8.068148,
    }),
});
