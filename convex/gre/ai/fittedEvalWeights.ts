// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.220366,
    manaWeight: 12.086552,
    tappedManaWeight: 11.086552,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.152747,
    colorCoverageWeight: 23.716609,
    flexWeight: 5.981488,
    combatReserveWeight: 6.0457,
    landTempoWeight: 3.034455,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.029708,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.503142,
    graveyardReachFraction: 0.164059,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.706435,
    latentFlashCreatureDiscount: 0.823991,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.761885,
    costTaxWeight: 5.972275,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.726687,
    deploymentLoneDecay: 0.739789,
    latent: Object.freeze({
        damage: 22.874056,
        cardAdvantage: 45.163268,
        lifeSwing: 7.727605,
        boardRemoval: 148.47714,
        ramp: 11.758415,
        evasion: 40.143828,
        tempo: 52.112966,
        disruption: 127.27098,
        recursion: 135.910694,
        tokens: 0.82978,
        pump: 9.039229,
        protection: 60,
        recurrence: 8.059591,
    }),
});
