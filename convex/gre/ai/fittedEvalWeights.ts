// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.229873,
    manaWeight: 12.086792,
    tappedManaWeight: 11.086792,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.15674,
    colorCoverageWeight: 23.699681,
    flexWeight: 5.961737,
    combatReserveWeight: 6.045496,
    landTempoWeight: 3.0344,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.029663,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.503134,
    graveyardReachFraction: 0.164209,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.696851,
    latentFlashCreatureDiscount: 0.792916,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.761876,
    costTaxWeight: 5.972412,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.745747,
    deploymentLoneDecay: 0.740104,
    latent: Object.freeze({
        damage: 22.905003,
        cardAdvantage: 44.668183,
        lifeSwing: 7.726807,
        boardRemoval: 148.636843,
        ramp: 11.759797,
        evasion: 40.144954,
        tempo: 52.211672,
        disruption: 127.53928,
        recursion: 135.9806,
        tokens: 0.876005,
        pump: 8.990546,
        protection: 60,
        recurrence: 8.059245,
    }),
});
