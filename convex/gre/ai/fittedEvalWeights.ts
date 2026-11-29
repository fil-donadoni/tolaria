// GENERATED — never edit by hand (issue #7653). `bun run bot:refit` writes
// this file (`rewriteDefaultEvalWeights`, `convex/gre/ai/verdicts/weightsLiteral.ts`)
// and, on the base, `derive:sync` writes it after each merge in its one derive
// commit (ADR 0157 § Option 1b): a PR carries Bot code, never its refit —
// `check:derived-in-diff` refuses a diff that moves it, `land:ready` restores
// it to the merge-base. What it is and why it is a pure function of the tree:
// `DEFAULT_EVAL_WEIGHTS` in `./evalWeights.ts`.
export const FITTED_EVAL_WEIGHTS = Object.freeze({
    lifeWeight: 8,
    permanentWeight: 5.248151,
    manaWeight: 12.185396,
    tappedManaWeight: 11.185396,
    finiteManaUseWeight: 4,
    manaDevWeight: 12.207746,
    colorCoverageWeight: 23.918018,
    flexWeight: 5.991343,
    combatReserveWeight: 6.048914,
    landTempoWeight: 3.035715,
    deckingWeight: 1.5,
    poisonWeight: 2,
    energyWeight: 6.030791,
    graveyardEngineWeight: 60,
    graveyardEngineFraction: 0.503256,
    graveyardReachFraction: 0.165701,
    recoverableSweepFraction: 0.8,
    heldDifferentialFraction: 0.25,
    latentCreatureDiscount: 0.681912,
    latentFlashCreatureDiscount: 0.859385,
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.762307,
    costTaxWeight: 5.971863,
    costTaxLibraryWeight: 6,
    deploymentDelayDecay: 0.745696,
    latent: Object.freeze({
        damage: 22.856148,
        cardAdvantage: 44.762262,
        lifeSwing: 7.747325,
        boardRemoval: 159.875589,
        ramp: 11.761885,
        evasion: 40,
        tempo: 52.061615,
        disruption: 134.714766,
        recursion: 136.884759,
        tokens: 0.820898,
        pump: 8.988097,
        protection: 60,
        recurrence: 8.074323,
    }),
});
