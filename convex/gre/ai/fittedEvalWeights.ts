// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.192117,
    manaWeight: 12.018856,
    tappedManaWeight: 11.018856,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.106376,
    colorCoverageWeight: 23.601702,
    flexWeight: 5.942459,
    combatReserveWeight: 6.042581,
    landTempoWeight: 3.032797,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.028282,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.502975,
    graveyardReachFraction: 0.163096,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.714095,
    latentFlashCreatureDiscount: 0.795734,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.761385,
    costTaxWeight: 5.994888,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.739242,
    deploymentLoneDecay: 0.756966,
    latent: Object.freeze({
        damage: 23.111566,
        cardAdvantage: 44.252894,
        lifeSwing: 7.859589,
        boardRemoval: 139.57197,
        ramp: 11.774998,
        evasion: 40.136011,
        tempo: 52.59026,
        disruption: 127.402452,
        recursion: 136.131098,
        tokens: 0.834383,
        pump: 9.043471,
        protection: 60.093701,
        recurrence: 8.065723,
    }),
});
