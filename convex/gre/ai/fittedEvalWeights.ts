// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.18989,
    manaWeight: 12.014865,
    tappedManaWeight: 11.014865,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.105086,
    colorCoverageWeight: 23.606672,
    flexWeight: 5.952294,
    combatReserveWeight: 6.042033,
    landTempoWeight: 3.032374,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.027917,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.502938,
    graveyardReachFraction: 0.162938,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.714669,
    latentFlashCreatureDiscount: 0.796287,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.761236,
    costTaxWeight: 5.994989,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.738797,
    deploymentLoneDecay: 0.756867,
    latent: Object.freeze({
        damage: 23.098786,
        cardAdvantage: 44.26388,
        lifeSwing: 7.861227,
        boardRemoval: 139.682587,
        ramp: 11.777794,
        evasion: 40.134188,
        tempo: 52.621108,
        disruption: 127.427331,
        recursion: 136.181306,
        tokens: 0.834605,
        pump: 9.042917,
        protection: 60.091864,
        recurrence: 8.064871,
    }),
});
