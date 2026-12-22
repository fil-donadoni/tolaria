// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.191622,
    manaWeight: 12.017947,
    tappedManaWeight: 11.017947,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.106087,
    colorCoverageWeight: 23.602842,
    flexWeight: 5.951997,
    combatReserveWeight: 6.042457,
    landTempoWeight: 3.032702,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.0282,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.502967,
    graveyardReachFraction: 0.163061,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.714221,
    latentFlashCreatureDiscount: 0.795848,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.761351,
    costTaxWeight: 5.994911,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.73914,
    deploymentLoneDecay: 0.756943,
    latent: Object.freeze({
        damage: 23.108639,
        cardAdvantage: 44.255282,
        lifeSwing: 7.859956,
        boardRemoval: 139.593046,
        ramp: 11.775605,
        evasion: 40.135602,
        tempo: 52.597228,
        disruption: 127.407481,
        recursion: 136.142368,
        tokens: 0.834432,
        pump: 9.043353,
        protection: 60.093262,
        recurrence: 8.065532,
    }),
});
