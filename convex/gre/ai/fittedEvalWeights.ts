// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.222444,
    manaWeight: 12.086524,
    tappedManaWeight: 11.086524,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.152767,
    colorCoverageWeight: 23.717359,
    flexWeight: 5.986133,
    combatReserveWeight: 6.045771,
    landTempoWeight: 3.034402,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.029663,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.503137,
    graveyardReachFraction: 0.164115,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.701872,
    latentFlashCreatureDiscount: 0.823855,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.761867,
    costTaxWeight: 5.972333,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.726816,
    deploymentLoneDecay: 0.739616,
    latent: Object.freeze({
        damage: 22.873542,
        cardAdvantage: 45.163208,
        lifeSwing: 7.727314,
        boardRemoval: 148.509044,
        ramp: 11.759177,
        evasion: 40.144199,
        tempo: 52.123291,
        disruption: 127.277918,
        recursion: 135.940579,
        tokens: 0.82963,
        pump: 9.038582,
        protection: 60,
        recurrence: 8.059507,
    }),
});
