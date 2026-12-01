// Pure Forge-scale creature body math (ADR 0018), extracted from `cardValue.ts`
// (issue #1426) so it is a LEAF module both the latent `cardValue` primitive
// AND the per-Op value model (`gre/ai/**`, which values a `createToken` Op by
// its token's body) can import without a cycle. No `GameState`, no
// `Math.random`, no mutation — importable from the client bundle exactly like
// `cardValue.ts`.

// Realized worth of a creature on the battlefield: a base, power- and
// toughness-weighted body plus keyword bonuses — its BOARD characteristics
// only (issue #11450: what it cost is not on the board, so a vanilla 2/2 token
// and Grizzly Bears are worth the same in play). The latent worth of a card
// not yet cast adds a mana-value term on top, its cost proxy. Forge
// magnitudes (a vanilla 2/2 ≈ 160). Power-scales evasion / combat amplifiers
// (their value grows with the damage they push through), flat for binary
// keywords, negative for defender.
const CREATURE_BASE = 100;
const W_CR_POWER = 15;
const W_CR_TOUGHNESS = 14;
const W_CR_MV = 5;

/** The realized worth of the SMALLEST creature this scale can produce: a 1/1
 *  with mana value 0 and no keywords. Nothing on a battlefield moves the
 *  `creatures` eval term by less than this and is still a creature — a +1/+1
 *  counter is `W_CR_POWER + W_CR_TOUGHNESS`, a fifth of it.
 *
 *  Exported for the debug UI (issue #3404), which needs a floor below which a
 *  change in the term must NOT be read as "a creature appeared or died".
 *  Derived here rather than typed as a literal over there: these four
 *  constants are the scale's definition, and a copy of 129 in another file
 *  goes stale the first time one of them moves. */
export const SMALLEST_CREATURE_BODY =
    CREATURE_BASE + W_CR_POWER + W_CR_TOUGHNESS;

/** Keyword → realized-value bonus, as a function of the creature's (floored)
 *  effective power.
 *
 *  DELIBERATELY FIXED, not fitted (issue #5356). These magnitudes are not
 *  `EvalWeights` terms and `bun run fit:weights` never sees them, on purpose:
 *  a keyword row reaches the leaf only inside the `creatures` term, whose
 *  scale the fit already owns, and no Verdict discriminates one keyword from
 *  another — the keyword blade entries (issues #5345/#5356) are
 *  `expect.predicate` Test Positions precisely so they do not oblige a refit
 *  that would cascade through every pinned snapshot. A per-keyword weight
 *  would be a dimension with no data under it. What the fixed numbers got
 *  wrong was CONTEXT, and that is board-aware now in the evaluator: a
 *  landwalk with no such land across the table and protection from a colour
 *  the opponents have provably not shown are taken back to zero
 *  (`ai/keywordRelevance.ts`). Menace and the other evasion rows stay flat:
 *  their worth hangs on blockers that change every turn, which the rollouts
 *  play out (menace held 17-18/20 with its row in issue #5345's measurement).
 *
 *  Structured as a table so an unimplemented keyword is zero-cost to add:
 *  drop in one entry. Restricted to the implemented keyword vocabulary
 *  (CR 702). Evasion and combat amplifiers are power-scaled; binary
 *  keywords are flat; `defender` is a penalty (the creature can't attack, so its
 *  power pushes no damage). Both `"first strike"` (the canonical engine spelling,
 *  see phases.ts) and the hyphenated form are accepted. */
const KEYWORD_BONUS: Record<string, (power: number) => number> = {
    // Evasion — harder-to-block damage scales with power (CR 509.1b).
    flying: (p) => 10 * p,
    fear: (p) => 8 * p,
    unblockable: (p) => 12 * p,
    intimidate: (p) => 8 * p,
    skulk: (p) => 6 * p,
    horsemanship: (p) => 10 * p,
    // Flanking (CR 702.25): its trigger lives on no definition, so no script
    // prices it; a discount on every block, same order as a rampage.
    flanking: () => 6,
    // Dethrone (CR 702.105): same reason; a counter on most swings, worth about
    // what a permanent +1/+1 is once, discounted for the life condition.
    dethrone: () => 8,
    // Training (CR 702.149): same reason; a counter on the swings beside a bigger
    // creature, discounted further than dethrone for needing that partner.
    training: () => 6,
    // Persist (CR 702.79), Undying (CR 702.93): same reason; a second body on the
    // first death, the in-play price their return script had
    // (`dslRealizedAbilityValueById`).
    persist: () => 140,
    undying: () => 140,
    // Provoke (CR 702.39): same reason; a removal-shaped lever on each swing,
    // worth little on a small body, which a block kills first.
    provoke: (p) => 3 * p,
    // Enlist (CR 702.154): same reason, its trigger lives on no definition; the
    // price of a tap that adds a partner's power, and only when attacking.
    enlist: () => 4,
    // Melee (CR 702.121): same reason; +1/+1 on every swing at the opponent,
    // gone at end of turn, the order of a flanking discount.
    melee: () => 6,
    shadow: (p) => 10 * p,
    // Combat amplifiers — value grows with power.
    trample: (p) => 5 * p,
    "first strike": (p) => 5 + 4 * p,
    "first-strike": (p) => 5 + 4 * p,
    // Binary keywords — flat.
    vigilance: () => 8,
    reach: () => 5,
    indestructible: () => 30,
    haste: () => 10,
    banding: () => 5,
    // Defender — can't attack: its power is dead weight (CR 702.3a).
    defender: () => -30,
    // Evasion / combat amplifiers the table once left at 0 (issue #5152).
    // Menace (CR 702.111) needs two blockers: weaker than flying, still power-scaled.
    menace: (p) => 6 * p,
    // Lifelink (CR 702.15): a life swing per damage dealt, so power-scaled.
    lifelink: (p) => 6 * p,
    // Deathtouch (CR 702.2): flat kill threat plus a small share of the body.
    deathtouch: (p) => 20 + 2 * p,
    // Double strike (CR 702.4) ≈ first strike + the extra power it deals.
    "double strike": (p) => 5 + 14 * p,
    "double-strike": (p) => 5 + 14 * p,
    // Infect / wither (CR 702.90 / 702.80): damage-equivalent, power-scaled.
    infect: (p) => 8 * p,
    wither: (p) => 5 * p,
    // Resilience — flat (CR 702.18 shroud / 702.11 hexproof).
    shroud: () => 15,
    hexproof: () => 15,
    // NOT here (priced once, by their expanded trigger script via
    // `dslRealizedAbilityValueById`, so a row would count twice): exalted,
    // prowess, battle cry, annihilator, ward, fading, echo. Only a keyword whose
    // expansion or companion ability carries no `effects`/`aiEffects` script
    // is priced in this table — guarded by `creatureKeywordBonus.bot.test.ts`.
    // Negative rows: a permanent that stays tapped or leaves is worth less.
    "does-not-untap": () => -40,
    "may-choose-not-to-untap": () => -10,
    // NOT here: echo (CR 702.30) — its `echoTrigger` companion carries an
    // `aiEffects` script (pay or sacrifice) the realized ability reader
    // already prices (issue #5355).
};

/** Parametrized keyword families (a colour, a land type, a number in the
 *  printed string), matched against the FULL declared string — the same shape
 *  the Mechanics Registry's `bindingPattern` rows use. One row per family
 *  (issue #5152). Fading / vanishing are NOT here: their worth depends on the
 *  remaining counters, see `timeLimitedPenalty`. */
const KEYWORD_FAMILY_BONUS: readonly {
    readonly pattern: RegExp;
    readonly bonus: (power: number, match: RegExpExecArray) => number;
}[] = [
    // Landwalk (CR 702.14): evasion against a deck that has the land.
    {
        pattern:
            /^(snow )?(plains|island|swamp|mountain|forest|desert)walk$|^legendary landwalk$/,
        bonus: (p) => 4 * p,
    },
    // Protection (CR 702.16): resilience, one flat value for every quality.
    { pattern: /^protection from /, bonus: () => 15 },
    // Hexproof from [quality] (CR 702.11d): hexproof against one quality of
    // source only, so it is worth less than full hexproof's flat 15.
    { pattern: /^hexproof from /, bonus: () => 10 },
    // Rampage (CR 702.23): its trigger carries no script value.
    { pattern: /^rampage \d+$/, bonus: () => 6 },
];

const VANISHING_KEYWORD = /^vanishing (\d+)$/;

/** Counters a creature's vanishing keyword reads. */
export type KeywordCounters = Readonly<Record<string, number>>;

/** The time-limited discount of a vanishing creature (CR 702.63): the fewer
 *  time counters left, the sooner it is sacrificed. `counters` is the live
 *  instance's counter bag; omitted (the definition path), the printed `N`.
 *  Fading is NOT priced here: its upkeep trigger carries an `aiEffects`
 *  script the realized ability reader already values, and vanishing's has
 *  none — a second fading row would count the same clock twice. */
function timeLimitedPenalty(
    keyword: string,
    counters: KeywordCounters | undefined
): number {
    const match = VANISHING_KEYWORD.exec(keyword);
    if (!match) return 0;
    const remaining = counters ? (counters.time ?? 0) : Number(match[1]);
    return -(12 + 12 * Math.max(0, 5 - remaining));
}

/** Every keyword shape `keywordBonusFor` prices: the exact table keys and the
 *  parametrized patterns (families + the time-limited vanishing row). Exported
 *  for the double-pricing guard (issue #5355), which demands that none of them
 *  also carries an ability script `dslRealizedAbilityValueById` values. */
export const PRICED_KEYWORD_SHAPES: {
    readonly exact: readonly string[];
    readonly patterns: readonly RegExp[];
} = {
    exact: Object.keys(KEYWORD_BONUS),
    patterns: KEYWORD_FAMILY_BONUS.map((f) => f.pattern).concat([
        VANISHING_KEYWORD,
    ]),
};

/** The flat `KEYWORD_BONUS` contribution one keyword occurrence makes at
 *  `power`, or 0 for a keyword the table does not price. Exported so a caller
 *  that must UNDO one occurrence's contribution reads the same table
 *  `creatureValueRaw` added it from, rather than re-typing the magnitude —
 *  `evaluate.ts` subtracts the occurrences that came from a duration-scoped
 *  defensive grant, which are priced by threat instead (issues #2937/#2938,
 *  `ai/protectionValue.ts`). */
export function keywordBonusFor(
    keyword: string,
    power: number,
    counters?: KeywordCounters
): number {
    const exact = KEYWORD_BONUS[keyword];
    if (exact) return exact(power);
    for (let i = 0; i < KEYWORD_FAMILY_BONUS.length; i++) {
        const family = KEYWORD_FAMILY_BONUS[i];
        const match = family.pattern.exec(keyword);
        if (match) return family.bonus(power, match);
    }
    return timeLimitedPenalty(keyword, counters);
}

/** The keywords whose `KEYWORD_BONUS` is earned by ATTACKING (issue #5154):
 *  evasion and the combat amplifiers push damage through a block, haste and
 *  vigilance are about the attack declaration itself. `reach` is the one
 *  block-side keyword the table prices; `defender` and `indestructible`,
 *  `banding` are neither share. */
const ATTACK_SHARE_KEYWORDS: ReadonlySet<string> = new Set([
    "flying",
    "fear",
    "unblockable",
    "intimidate",
    "skulk",
    "horsemanship",
    "shadow",
    "trample",
    "first strike",
    "first-strike",
    "vigilance",
    "haste",
    // Issue #5152 rows that are earned by attacking.
    "menace",
    "double strike",
    "double-strike",
    "infect",
    "flanking",
    "dethrone",
    "enlist",
    "provoke",
    "training",
    "melee",
]);
const BLOCK_SHARE_KEYWORDS: ReadonlySet<string> = new Set(["reach"]);

/** The part of `creatureValueRaw` a creature earns by being ABLE TO ATTACK
 *  (issue #5154): its power term plus every attack-side keyword bonus. What a
 *  "can't attack" restriction takes away — the same fact `defender`'s flat
 *  penalty prices for the printed keyword (CR 702.3a), read off the body
 *  instead of a constant so a 6/6 under a Pacifism loses more than a 1/1.
 *  Power must already be floored at 0. */
export function creatureAttackShareRaw(
    power: number,
    staticAbilities: readonly string[]
): number {
    let share = power * W_CR_POWER;
    for (let i = 0; i < staticAbilities.length; i++) {
        const keyword = staticAbilities[i];
        if (!ATTACK_SHARE_KEYWORDS.has(keyword)) continue;
        share += KEYWORD_BONUS[keyword]?.(power) ?? 0;
    }
    return share;
}

/** The block-side twin of {@link creatureAttackShareRaw}: the toughness term
 *  plus the block-side keyword bonus. What a "can't block" restriction takes
 *  away (CR 509.1b). Toughness must already be floored at 0. */
export function creatureBlockShareRaw(
    toughness: number,
    staticAbilities: readonly string[]
): number {
    let share = toughness * W_CR_TOUGHNESS;
    for (let i = 0; i < staticAbilities.length; i++) {
        const keyword = staticAbilities[i];
        if (!BLOCK_SHARE_KEYWORDS.has(keyword)) continue;
        share += KEYWORD_BONUS[keyword]?.(0) ?? 0;
    }
    return share;
}

/** The REALIZED body of a creature on the battlefield, from raw board
 *  characteristics — no game state, no mana value (issue #11450). Shared by
 *  the realized `evaluateCreature` (effective P/T), the Representative Victim
 *  and the per-Op token / animation valuers, so a permanent in play is priced
 *  by what it brings to the board and never by what it cost: a token copy and
 *  its original (CR 707.2), and a vanilla token and the card it mirrors, read
 *  the same. A token's fragility (CR 111.7, 704.5d) is priced by simulation,
 *  not here. Power / toughness must already be floored at 0. */
export function creatureBoardValueRaw(
    power: number,
    toughness: number,
    staticAbilities: readonly string[],
    /** The live instance's counters (fading / vanishing read them); omitted on
     *  the definition path, which uses the printed count. */
    counters?: KeywordCounters
): number {
    let value = CREATURE_BASE + power * W_CR_POWER + toughness * W_CR_TOUGHNESS;
    for (let i = 0; i < staticAbilities.length; i++) {
        const keyword = staticAbilities[i];
        value += keywordBonusFor(keyword, power, counters);
    }
    return value;
}

/** The LATENT creature body of a card not yet in play (hand, library,
 *  graveyard: `cardValue*`): {@link creatureBoardValueRaw} plus a mana-value
 *  term, the proxy for what the card still has to be cast for (issue #11450).
 *  Power / toughness must already be floored at 0. */
export function creatureValueRaw(
    power: number,
    toughness: number,
    mv: number,
    staticAbilities: readonly string[],
    counters?: KeywordCounters
): number {
    return (
        creatureBoardValueRaw(power, toughness, staticAbilities, counters) +
        mv * W_CR_MV
    );
}

// The non-creature twin (issue #4903): the latent worth of a non-creature
// card with no script, `base + MV × k`. Here rather than in `cardValue.ts` so
// the Representative Victim (`ai/representativeVictim.ts`) prices a typical
// artifact or enchantment from the same formula without importing the latent
// card-value primitive.
const NONCREATURE_BASE = 8; // base latent worth of a non-creature card (MV 0)
const W_NC_MV = 10; // per mana value, non-creature latent worth

/** `NONCREATURE_BASE + MV × W_NC_MV` — a script-less non-creature's worth. */
export function nonCreatureBodyRaw(mv: number): number {
    return NONCREATURE_BASE + mv * W_NC_MV;
}
