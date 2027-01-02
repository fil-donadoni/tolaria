// The single, explicit calibration surface for the play Bot's leaf evaluator
// (`convex/gre/evaluate.ts`) and search reward mapping (`convex/gre/search.ts`)
// — issue #2683, prerequisite of calibration (#1929), a fitted evaluation, and
// ladder-variant strength experiments (map #1892). Before this module every
// weight was a scattered module-level constant; a calibration fit or a
// strength experiment had to edit source and rebuild. Now `evaluate()` and the
// reward mapping take an explicit `EvalWeights` vector (defaulted to
// `DEFAULT_EVAL_WEIGHTS`, so every existing call site is unchanged), and
// `SearchVariant.evalWeights` (`searchVariant.ts`) lets a ladder run override
// any subset with no code edit.
//
// THE LINE THIS TYPE DRAWS (read before adding a field): a constant belongs
// here iff it scales, weighs, or thresholds a term the evaluator or the
// reward mapping produces — a magnitude a calibration fit or a strength
// experiment could sensibly vary and still get a well-formed (if weaker or
// stronger) bot. A constant is deliberately EXCLUDED when it is a STRUCTURAL
// SEARCH BOUND instead: a value the ISMCTS algorithm needs to hold a specific
// invariant (termination, a bounded rollout, a fixed resource ceiling) rather
// than to express a preference. Swapping a structural bound changes what the
// search COMPUTES, not how good its answer is — a vector allowed to set
// `MAX_TREE_DEPTH: 0` is a footgun, not a strength lever. The excluded
// structural bounds stay module consts in `search.ts`: `MAX_TREE_DEPTH`,
// `MAX_ROLLOUT_PLIES`, `MAX_ROLLOUT_TURNS`, and the
// production `DEFAULT_BUDGET` (`SearchBudget` — iterations/timeMs is already
// its own type, for the same reason: a resource ceiling, not an evaluation
// choice).
import type { Feature } from "./featureBasis";
import { FITTED_EVAL_WEIGHTS } from "./fittedEvalWeights";
import type { GeneratedWeights } from "./generatedVector/committedWeights";

/** The two fitted creature-in-hand discounts of ONE weight vector (issue
 *  #5012) — `EvalWeights.latentCreatureDiscount` and
 *  `latentFlashCreatureDiscount`, lifted out of the vector so a reader that
 *  has only the registry id (`cardValueById`) can be priced at the SAME vector
 *  as the hand term instead of the committed one. */
export interface LatentCreatureDiscounts {
    readonly creature: number;
    readonly flash: number;
}

/** The fitted price of ONE UNIT of each feature-basis dimension — the latent
 *  worth an Effect Script Op contributes per unit of what it does (issue
 *  #3398, PRD #3397). One weight per `FEATURE_BASIS` dimension, so a verdict
 *  can lower removal without lowering card draw (PRD #3397 story 11).
 *
 *  What ONE UNIT is, per dimension — the unit is part of the contract, since
 *  the weight is meaningless without it:
 *
 *   | dimension       | one unit                                              |
 *   | --------------- | ----------------------------------------------------- |
 *   | `damage`        | one point of damage                                   |
 *   | `cardAdvantage` | one card drawn                                        |
 *   | `lifeSwing`     | one life point                                        |
 *   | `boardRemoval`  | **one REPRESENTATIVE permanent taken off the board**  |
 *   | `ramp`          | one mana produced                                     |
 *   | `evasion`       | one temporary keyword grant                           |
 *   | `tempo`         | one representative permanent returned to hand         |
 *   | `disruption`    | one countered spell                                   |
 *   | `recursion`     | one creature returned from graveyard to battlefield   |
 *   | `tokens`        | one point of a created token's own body worth         |
 *   | `pump`          | one +1/+0 or +0/+1                                    |
 *   | `protection`    | one one-shot destroy-proof shield                     |
 *
 *  `boardRemoval` (and the `tempo` bounce that shares its victim) is the one
 *  whose unit count is NOT a constant: a targeted, board-affecting Op counts
 *  the realised board loss of its BEST LEGAL TARGET on the current board over
 *  the representative victim's (`ai/latentBoard.ts`), so Stone Rain against
 *  three Forests and Swords to Plowshares against Shivan Dragon are different
 *  numbers from the same weight. That is the whole point of issue #3398: the
 *  fixed `DESTROY_VALUE = 160` priced every removal spell at a 2/2 whatever it
 *  faced, so announcing Stone Rain against a 17-point land cost 205 margin
 *  points and the Bot never cast it (issue #3322,
 *  `docs/research/greedy-vs-search.md`).
 *
 *  With NO board attached (a context-free valuation — the Bot Drafter's pick
 *  heuristic, the resolution-choice ordering, a catalogue tool) the unit count
 *  falls back to exactly ONE representative victim, which is what reproduces
 *  today's numbers byte-for-byte.
 *
 *  Plus ONE member that is not a dimension price but a MULTIPLIER on a whole
 *  script (issue #5151): `recurrence` — how many times a standing triggered
 *  ability that fires on a turn-structure step (`PHASE_BEGIN`: an upkeep, a
 *  draw step, an end step, a combat step) is expected to fire over the life
 *  of its permanent, i.e. the turns the permanent is expected to survive.
 *  Read by `abilityScriptOpValue` (`ai/cardScriptValue.ts`) for a
 *  non-creature permanent's standing reading, so Black Vise's "4 damage every
 *  upkeep" is priced as a stream and not as one Shock. It rides in this record
 *  rather than beside it so it reaches every reader the dimension prices
 *  reach — through `contextFreeGrounding(latent)` — and is fitted like them
 *  (`latent.recurrence`, `verdicts/features.ts`). */
export type LatentWeights = Readonly<
    Record<Feature, number> & {
        /** Expected firings of a per-turn standing trigger over its
         *  permanent's life (issue #5151). Strictly above 1, or a repeating
         *  trigger is worth no more than a one-shot; asserted on the committed
         *  vector in `evalWeights.bot.test.ts`. */
        recurrence: number;
    }
>;

export type EvalWeights = {
    // --- evaluate.ts: leaf material/position weights (ADR 0018) -----------
    /** A won position's dominating, finite magnitude (`evaluate.ts`'s
     *  `WIN_SCORE`) — large enough that the bot always prefers lethal, finite
     *  so two winning lines stay comparable by material margin. */
    winScore: number;
    /** Per life point (`W_LIFE`; 20 life ≈ one creature). */
    lifeWeight: number;
    /** Board-presence bonus for every permanent in play (`W_PERMANENT`). */
    permanentWeight: number;
    /** Per UNTAPPED mana source (`W_MANA`). */
    manaWeight: number;
    /** Per TAPPED mana source (issue #3377). A tapped source is still a source:
     *  it untaps in its controller's next untap step (CR 502.3), so tapping one
     *  to pay for something forfeits this turn's option, not the permanent.
     *  Scored below `manaWeight` — having mana available NOW is worth something
     *  — but nowhere near zero, which is what it used to be worth.
     *
     *  Bounded on BOTH sides by measurement, not taste:
     *   - strictly BELOW `manaWeight`, or an untapped source stops outranking a
     *     tapped one and the bot cannot see that attacking with a mana dork
     *     costs it the mana (`evaluate.bot.test.ts`);
     *   - far enough ABOVE zero that tapping out for a lasting payoff is not a
     *     material loss. Measured on the issue-#3377 DecisionTrace: putting a
     *     permanent +1/+1 counter on a creature is worth `creatures` +29 against
     *     a `flexibility` −6, so four tapped sources must cost less than 23 —
     *     i.e. this weight must exceed 6.25. At 9 they cost 12, and the
     *     activation is correctly a gain.
     *
     *  The land-drop invariant (issue #149) is untouched: a land ENTERS
     *  untapped and so is still scored at the full `manaWeight`. */
    tappedManaWeight: number;
    /** Per REMAINING USE of a finite mana source — one whose mana ability pays
     *  by removing counters from itself (CR 118.3 / 122.1, issue #3530). The
     *  `finiteManaUses` term is this weight times the charges left, so it is
     *  what spending one costs and what destroying the source takes away.
     *
     *  The PRIOR is `manaWeight − tappedManaWeight` — the premium this vector
     *  already puts on a source being usable RIGHT NOW, which is precisely what
     *  one activation is worth. It must also be strictly above that premium, or
     *  paying with one finite source instead of two renewable ones still reads
     *  as a gain (the +1.000000 issue #3530 measured); at the prior's own
     *  numbers the two are equal and the fit is what separates them, against the
     *  depletion-land verdict in the corpus. */
    finiteManaUseWeight: number;
    /** Per on-curve land, the mana-development term (`W_MANA_DEV`, issue
     *  #2686): a land contributes this ON TOP of `permanentWeight` +
     *  `manaWeight` while the player's land count is still below the total
     *  mana value of the cards in hand (the mana the hand still wants to
     *  spend casting). A land whose mana the hand no longer needs (flooded)
     *  contributes zero. Sized symmetric with `manaWeight` so an on-curve
     *  land reads `5 + 12 + 12 = 29`, decisively above the 16 a 2-life gain
     *  is worth — see the calibration note in `evaluate.ts`'s
     *  `manaDevelopmentTerm`. */
    manaDevWeight: number;
    /** Full worth of a mana base that supplies EVERY colour its own seat
     *  needs — the colour-coverage term (issue #3532, PRD #3526). The term is
     *  this weight times a coverage fraction in [0, 1], so this is the whole
     *  swing between a base that covers what the seat wants and one that
     *  covers none of it, and the margin between the two seats is what prices
     *  colour denial and colour screw.
     *
     *  Sized at two mana sources for the PRIOR: losing a colour outright is
     *  the base being wrong in a way no further land of the wrong type fixes,
     *  which is worth more than the one source a denial spell physically
     *  removes — and well under a card, because a colour the opponent cannot
     *  produce this turn is not a colour they can never produce. The fit moves
     *  it from there (`verdicts/features.ts`); the blade entries that guard it
     *  discriminate on the SIGN, not the magnitude.
     *
     *  READ IT BESIDE `manaDevWeight`, never alone: issue #3531 made the
     *  development term's demand colour-aware too (`coversCostColors` gates
     *  `raise(c)`), so a colour-dead hand card is already kept out of the
     *  curve's top end. On the own seat the two terms move together over part
     *  of their range, which means a refit splits one signal across two
     *  weights — the same refit that introduced this one moved `manaDevWeight`
     *  9.512 → 9.679, and neither number is evidence about its own term in
     *  isolation. What separates them: development is about the land COUNT the
     *  curve still wants, this is about a colour the base cannot produce AT
     *  ALL, and only this one has an opponent-seat half. */
    colorCoverageWeight: number;
    /** Bonus per castable held instant / live flexible activation, the
     *  reactive-flexibility term (`W_FLEX`). */
    flexWeight: number;
    /** Cap on how many instants/activations `flexWeight` credits
     *  (`FLEX_CARD_CAP`). */
    flexCardCap: number;
    /** Per held instant-speed card the player tapped below before its own
     *  combat, the combat-reserve term (issue #8701, `combatReserveTerm` in
     *  `evaluate.ts`). Its PRIOR is `flexWeight`'s: the combat window is one
     *  more window the held trick would have covered, priced like the
     *  option `flexibility` already prices for the rest of the turn cycle. */
    combatReserveWeight: number;
    /** The tempo, over the tapped premium, of an untapped land kept in hand
     *  for a turn that needs it — the land-tempo term (issue #8701,
     *  `landTempoTerm` in `evaluate.ts`). On an idle turn the enters-tapped
     *  drop beats the untapped one by exactly this weight, so any positive
     *  value keeps the sign; the prior, 3, sits above the one-point floor
     *  under which "one land outranks the other" is true in float arithmetic
     *  and false in play (`FIT_BANDS`, `verdicts/fit.ts`). */
    landTempoWeight: number;
    /** Per extra distinct colour an untapped source can produce — smart
     *  auto-tap ranking only, never the bot's own move search
     *  (`W_SOURCE_BREADTH`). */
    sourceBreadthWeight: number;
    /** Bonus for an untapped source that is also dual-purpose (a manland) —
     *  smart auto-tap ranking only (`W_SOURCE_DUAL_PURPOSE`). */
    sourceDualPurposeWeight: number;
    /** Fraction of the worst-case held-trick swing folded into a declared
     *  block's valuation (`BLOCK_CAUTION_FRACTION`). */
    blockCautionFraction: number;
    /** Library size at or above which the decking term is EXACTLY ZERO
     *  (`libraryTerm`, evaluate.ts). Narrow support in the ADR 0070 §5 sense:
     *  an ordinary mid-game library is above this, so the term cannot move a
     *  position that is not actually near decking. */
    deckingHorizon: number;
    /** Per squared card of deficit below `deckingHorizon`. Quadratic so the
     *  gradient is shallow where decking is theoretical and steep where it
     *  decides the game — the same shape the danger clock uses for life. */
    deckingWeight: number;
    /** Poison counters a player can still take before the CR 704.5c loss
     *  (`POISON_LOSS_COUNTERS` minus those held) at or above which the poison
     *  term is EXACTLY ZERO (`poisonTerm`, evaluate.ts) — `libraryTerm`'s
     *  horizon, for the other alternate loss. At the loss threshold itself
     *  (10) the term's support is "holds any poison at all", so a game with
     *  no infect in it is byte-identical. */
    poisonHorizon: number;
    /** Per squared counter of deficit below `poisonHorizon`. Quadratic for the
     *  reason `deckingWeight` is: the first counter is a chip, the ninth is
     *  one hit from losing. */
    poisonWeight: number;
    /** CR 107.14 / 122.1 (issue #9694) — per energy counter the player holds
     *  (`energyTerm`, evaluate.ts). Linear: energy is a spendable pool, every
     *  counter buys the same thing back. Exactly zero with no energy, so a
     *  game with no energy card in it is byte-identical. */
    energyWeight: number;
    /** Per spell a graveyard-play ENGINE can still cast out of its
     *  controller's graveyard (`graveyardEngineTerm`, evaluate.ts). Zero
     *  contribution unless such an engine is on the battlefield, so the term
     *  is exactly absent from every ordinary board. Sized to make filling
     *  one's OWN graveyard visible against the library it costs, without
     *  forcing it: a self-mill must remain a choice the search explores, not
     *  one the leaf dictates. */
    graveyardEngineWeight: number;
    /** Cap on how many such spells are credited, so an enormous graveyard
     *  cannot dominate the leaf (the mana to cast them is the real limiter,
     *  and this term does not model it). */
    graveyardEngineCap: number;
    /** Issue #7783 — fraction of a castable graveyard card's latent worth
     *  that ONE engine cast is credited (`graveyardEngineTerm`, evaluate.ts),
     *  never more than `graveyardEngineWeight`. The term prices the OPTION of
     *  casting; an option worth more than the card it casts makes spending
     *  it (an escape) a loss, so the Bot never takes the mid-line escape. */
    graveyardEngineFraction: number;
    /** Fraction of a REACHABLE graveyard card's latent worth credited to its
     *  owner (`graveyardReachTerm`, evaluate.ts; issue #3042). Zero
     *  contribution unless the owner can actually reach the card — see
     *  `ai/graveyardReach.ts` for the gate; a graveyard with no reachable
     *  payoff scores exactly as it did before the term existed.
     *
     *  A FRACTION, not a weight on a count, and deliberately well below 1:
     *  the term must never make losing a permanent a wash. A creature dying
     *  moves its full realized worth out of the `creatures` term (plus
     *  `permanentWeight`) and returns only this fraction of its LATENT worth,
     *  so a trade stays a decisive loss and the bot does not start chump-
     *  blocking for free — the contrast `evaluate.bot.test.ts` measures. */
    graveyardReachFraction: number;
    /** How many reachable graveyard cards are credited, best-first. A payoff
     *  can be used a bounded number of times before the mana and the cards to
     *  use it run out, and this term models neither — so an enormous graveyard
     *  cannot dominate the leaf. */
    graveyardReachCap: number;
    /** Issue #4880 — fraction of the RECOVERABLE part of a sweep's swing a
     *  card in hand is credited with (`LatentLens.sweepUnits`,
     *  `ai/latentBoard.ts`). A member is recoverable when its owner wins it
     *  back in the ordinary course of the game: a land is replaced by the
     *  next land drop (CR 305.2), a nontoken card returned to hand is recast.
     *
     *  The realised swing of such a sweep DECAYS once it resolves — the
     *  opponent redraws lands, recasts what was bounced — while its price in
     *  hand, read off each leaf's board, never does. Credited in full, a held
     *  Armageddon is worth its whole sweep at every leaf of the horizon, the
     *  line that cast it watches the opponent recover, and holding dominates
     *  at any depth: the Bot never casts the sweep it should. A FRACTION below
     *  1 makes the swing worth most when taken now. The members that are gone
     *  for good (a creature destroyed, a token bounced) are credited in full:
     *  their loss does not decay, and their pricing is unchanged. */
    recoverableSweepFraction: number;
    /** Issue #5560 (ADR 0151) — fraction of a `$each` one-shot's
     *  Differential Reading (`eachPlayerDifferentialValue`,
     *  `ai/opValuers.ts`) a card in hand is credited with: the
     *  `recoverableSweepFraction` pattern, for a swing that decays the same
     *  way. The search resolves the cast through the real GRE, so casting
     *  moves the margin by what the resolution realises minus the card's hand
     *  price — and the Differential makes that price the realised swing by
     *  construction: credited in full, casting is a tie at one ply and the
     *  Bot keeps the mana. Yet the swing decays once it resolves — a refilled
     *  hand is played out over turns, a sacrificed creature is replaced — so
     *  a FRACTION below 1 makes it worth most when taken now. A negative
     *  reading stays floored at zero in hand (`latentValue`): the card held is
     *  an option, and casting it realises the loss the floor declines. A
     *  standing each-step engine recurs, so its board face is whole; in HAND
     *  it takes this share of that reading and a negative one reads 0, or
     *  casting ties holding. */
    heldDifferentialFraction: number;

    // --- search.ts: tree selection + reward-mapping weights ----------------
    /** UCB1 exploration constant (`UCB_C`). The SOLE override path for this
     *  value is `SearchVariant.evalWeights.ucbC` (`searchVariant.ts`) — the
     *  old dedicated `SearchVariant.ucbC` field is retired in the same change
     *  that introduced this type, so there is exactly one place a ladder
     *  variant sets it. */
    ucbC: number;
    /** Weight of the soft reactive prior added to UCB1
     *  (`REACTIVE_PRIOR_C`). */
    reactivePriorC: number;
    /** Chance the rollout default policy plays a uniform-random move
     *  (`ROLLOUT_EPSILON`). */
    rolloutEpsilon: number;
    /** Lower rollout-policy random-move chance on a reactive combat line
     *  (`ROLLOUT_EPSILON_REACTIVE`). */
    rolloutEpsilonReactive: number;
    /** Soft penalty subtracted from a discouraged move's reward in the
     *  rollout default policy (`ROLLOUT_GUARDRAIL_PENALTY`). */
    rolloutGuardrailPenalty: number;
    /** The rollout probe cut's TARGET-SIGN tie-break (issue #11503,
     *  `rolloutProbeCandidates`): `1` ranks, between candidates of one move
     *  kind, the one announcing fewer misdirected targets first — a harmful
     *  slot at, or a beneficial slot away from, the mover's Acting Player
     *  (`actingPlayerFor`, CR 724.5) — before enumeration order. `0` is
     *  production: enumeration order alone, ADR 0184. An off-by-default
     *  measurement arm (`rollout-probe-target-sign`), never fitted. */
    rolloutProbeTargetSign: number;
    /** 1: the rollout default policy reads an Instant cast at a permanent
     *  in an idle window (`isIdleWindowInstantCast`, `search.ts`) as
     *  discouraged —
     *  the guardrail penalty in the greedy pick, out of the random draw's
     *  pool. 0: off (the `no-idle-cast-guard` ladder arm). A switch, not a
     *  weight: nothing between the two values means anything. */
    rolloutIdleCastGuard: number;
    /** Width of the reward band reserved, at each terminal extreme, for the
     *  surviving material margin (`TERMINAL_BAND`). */
    terminalBand: number;
    /** Material margin (in `evaluate` units) that fills a half-band
     *  (`MATERIAL_FULL`). */
    materialFull: number;
    /** Share of the half-band `materialSignal` (`search.ts`) fills LINEARLY
     *  before its compressive tail takes over (issue #8954). The open band is
     *  linear at the full `1 / materialFull` slope for a margin up to
     *  `materialLinearShare · materialFull`; beyond it the remaining
     *  `1 − materialLinearShare` of the half-band is filled by `t / (1 + t)`,
     *  which is strictly monotone for every finite margin, so no two leaves
     *  in the open band ever share a reward. `1` — the base vector — is the
     *  historical hard clip (flat past ±`materialFull`); the `reward-soft-tail`
     *  ladder variant sets 0.6. Not the default yet: ADR 0176 records why. */
    materialLinearShare: number;
    /** The Root Heuristic Share λ (issue #9045, PRD #9043): the FIXED share
     *  the one-ply policy value of each root candidate — `policyValue` of the
     *  position right after the move, mapped through `rewardFromValue` — holds
     *  in the Brain's root verdict. Every root rule reads ONE score,
     *  `(1 − λ) · mean rollout reward + λ · one-ply reward` (`makeRootScorer`
     *  in `search.ts`); a candidate with no memoized one-ply value blends with
     *  its own mean. At a starved root the share never drops under the
     *  `STARVED_ROOT_PRIOR_VISITS` virtual rollouts the one-ply reading has
     *  always counted for, so λ is a floor there, not a replacement. `0` is
     *  the pre-#9045 Brain, byte-identical (the `root-heuristic-share-0` ladder
     *  variant); the value here was chosen by the grid ADR 0177 records —
     *  bounded below by the reconstructed issue #8954 position, above by the
     *  held-trick entries where only the rollouts see the window a greedy cast
     *  gives up. Root only: the in-tree PUCT priors are unchanged. Never
     *  fitted. */
    rootHeuristicShare: number;
    /** The Playbook Root Weight (ADR 0187 Decision 2): the coefficient of
     *  the Playbook's own PUCT term on the proposed root move,
     *  `w · √(parentVisits) / (1 + childVisits)` (`playbookRootBonus` in
     *  `search.ts`). Root only, the Bot's own decision only: inside the tree
     *  the selection is today's. `selectRootMove` still reads the search's
     *  statistics, so at a moderate weight a proposal that loses on the
     *  engine loses; a weight large next to the reward gap and the budget
     *  crowds every other candidate out of the visit band, and then the
     *  proposal is played whatever it scores (`playbookRootBonus`). `0` is off — the shipped value, in
     *  every Difficulty (they differ by budget, never by weights), until the
     *  Playbook is first read on the exam (ADR 0187 Decision 9). A
     *  search-side constant, never fitted.
     *
     *  Since issue #12048 (ADR 0187 Amendment III) it is the pull at FULL
     *  confidence: the term weighs `playbookRootWeight · pull`, the pull
     *  being the store's fitted probability above chance
     *  (`playbook/calibration.ts`). Its value is set by measurement on
     *  store-side data and the held-out fifth of the `must` tier, never by
     *  hand and never on an exam Verdict. Still `0`. */
    playbookRootWeight: number;
    /** Fitted logistic margin → win-probability constant, ladder corpus
     *  (`CALIBRATED_REWARD_K`; issue #1929). */
    calibratedRewardK: number;
    /** Weight of a choice-node prior in UCB1 selection (`CHOICE_PRIOR_C`). */
    choicePriorC: number;
    /** Span of the Saturation Prior of in-tree selection
     *  (`saturationPriorTerms`, `search.ts`; issue #9095): at a declaration
     *  node of the bot's below the root whose children all carry the same
     *  mean reward, the child with the best one-ply policy value scores this
     *  much above the worst, linearly between. In UCB-score units, beside
     *  `ucbC`. `0` turns it off (the `no-saturation-prior` variant). Never
     *  fitted: a search-side constant. */
    saturationPriorC: number;
    /** Visit-count band for "near-equal" root candidates (`VISIT_TOL`,
     *  issue #138). */
    visitTol: number;
    /** Mean-reward band for "outcome-equal" root candidates (`OUTCOME_EPS`). */
    outcomeEps: number;
    /** Material-unit estimate of an extra turn's worth, the structural
     *  extra-turn root-selection credit (`EXTRA_TURN_VALUE`, issue #244). */
    extraTurnValue: number;
    /** Dominating penalty per misdirected target slot, the announcement-
     *  variant tie-break (`MISDIRECTION_WEIGHT`, issue #1888). */
    misdirectionWeight: number;
    // --- opValuers.ts: latent per-dimension script weights (issue #3398) ---
    /** The fitted price of one unit of each feature-basis dimension — see
     *  `LatentWeights` above for what a unit IS per dimension. Replaces the
     *  hand-picked per-Op point constants (`DESTROY_VALUE` and its siblings)
     *  that `ai/opValuers.ts` used to carry: those were unreachable to a fit
     *  and blind to the board. */
    /** The share of a creature's realized body a copy NOT in play (hand,
     *  returned-to-hand) is worth (was `cardValue.ts`'s `LATENT_DISCOUNT`,
     *  issue #4882). Everything a creature in hand has not yet done — spent
     *  the mana, survived the turn, attacked — is this discount; at the old
     *  fixed 0.85 a 12/12 in hand plus the counterspell protecting it summed
     *  to the 12/12 in play, so deploying it read as material-neutral.
     *  Fitted, with one invariant the fit cannot state: strictly below 1, or
     *  a creature in hand outranks the same creature in play (issue #149;
     *  asserted on the committed vector in `evalWeights.bot.test.ts`). */
    latentCreatureDiscount: number;
    /** `latentCreatureDiscount` for a creature with FLASH (issue #4882).
     *  CR 702.8a: "You may play this card any time you could cast an
     *  instant", so a flash creature still in hand at the leaf has not paid
     *  the deployment delay a sorcery-speed one has — it can enter at the
     *  opponent's end step with the same board. Priced apart, or fitting the
     *  sorcery-speed discount down (a held 12/12 losing a turn) drags every
     *  held flash creature down with it and the bot dumps them at sorcery
     *  speed. Same invariant: strictly below 1. */
    latentFlashCreatureDiscount: number;
    /** The share of its hand worth a card keeps per turn its owner's mana
     *  base needs before it can cast it (`ai/deploymentDelay.ts`): a card the
     *  current or next turn's mana covers keeps its whole latent worth, one a
     *  turn later this share, two turns later its square. Strictly inside
     *  (0, 1]: at 1 the hand term is blind to how long a hand takes to deploy. */
    deploymentDelayDecay: number;
    /** Issue #11473 — the share of its hand worth a card keeps per turn its
     *  owner's mana base needs before it covers the card's effective cost ON
     *  ITS OWN (its LONE wait, `ai/deploymentDelay.ts`): mana value read as a
     *  cost, a delay, never as worth. `deploymentDelayDecay` prices the turns
     *  it queues behind the rest of the hand; the two are fitted apart, since
     *  one shared decay refits to about 0.93 and erases the queue reading.
     *  Strictly inside (0, 1]: at 1 a seven-drop on three lands reads as
     *  close to the board as a two-drop castable now. */
    deploymentLoneDecay: number;
    /** The margin points one unit of mana a board-conditional mana source is
     *  still short of is worth (`manaSet`, `boardConditionalManaShortfall`):
     *  the Urza land that makes three once the other two are in play, read
     *  before they are. Each unit is taken at `manaSetDecay` per zone move
     *  its missing pieces are away, so the reading is a value of the
     *  position on the way to the set (ADR 0186, Decision 3). */
    manaSetWeight: number;
    /** The share of `manaSetWeight` a shortfall unit keeps per zone move
     *  between its missing pieces and the battlefield: a piece in hand is one
     *  move, in the library two, one when a search the seat holds finds it.
     *  Strictly inside (0, 1): at 1 the set reads as complete whatever is
     *  missing, at 0 only a complete set counts. */
    manaSetDecay: number;
    /** Issue #5154 — the fraction of a creature's ATTACK share
     *  (`creatureAttackShareRaw`: its power term plus the attack-side keyword
     *  bonuses) it loses while a static restriction forbids its attack
     *  (CR 508.1c — a Pacifism, a Moat on the other side), or while it sits
     *  tapped under a hard untap lock (CR 502.3, Meekstone). Below 1 at the
     *  prior: the power of a creature that cannot attack still kills what it
     *  blocks. Read by `ai/restrictionPricing.ts`; the restriction SOURCE
     *  earns the same number back, so this unit also prices the lock. */
    cannotAttackShare: number;
    /** The block-side twin (CR 509.1b): the fraction of a creature's BLOCK
     *  share (`creatureBlockShareRaw`) it loses for the attackers on the
     *  board it may not block. Below 1 at the prior: toughness still shields
     *  an attacker from burn. */
    cannotBlockShare: number;
    /** Issue #5363 — the margin points one mana of a known spell's cost is
     *  worth when a standing cost modifier moves it (CR 601.2f): a tax on
     *  the opponent's spells earns it per mana, one on its controller's own
     *  costs it, a reduction the other way round. Read by
     *  `ai/costModifierPricing.ts`; the source's board term, its removal
     *  lens and its hand face all carry the same number. */
    costTaxWeight: number;
    /** The margin points one mana of the EXPECTED tax on the next draw is
     *  worth: the library's mean mana a standing cost modifier adds to its
     *  cards (CR 601.2f, CR 504.1). The deck face of the same reading, read
     *  by `ai/costModifierPricing.ts`. */
    costTaxLibraryWeight: number;
    latent: LatentWeights;

    /** How many determinized worlds the block-quality root tie-break averages
     *  a candidate block over (`makeBlockDeltaLens`, issue #2876). It lives
     *  here rather than as a module const so a ladder variant can sweep it:
     *  the number it should be is an empirical question about how many samples
     *  separate "the opponent model says the trick is there" from the blind
     *  pool's dilution, and a const the ladder cannot move makes that question
     *  unfalsifiable. */
    blockWorldSamples: number;

    // --- generatedVector/: the generated columns' correction (ADR 0186) ----
    /** The weight table of the generated vector's columns (ADR 0186,
     *  Decision 1; issue #10862), column name → weight. PRESENT: the
     *  Evaluation reads the generated vector of the position and adds, to
     *  each side's total, the weighted sum of the columns counted on that
     *  side — the `generated` term (`generatedVector/correction.ts`). ABSENT:
     *  the vector is not read at all.
     *
     *  Absent from the committed vector, by construction: neither
     *  `FIT_BASE_EVAL_WEIGHTS` nor the fitted file names it, so the Bot
     *  players face never reads a generated column. A table reaches the
     *  Evaluation only through `SearchVariant.evalWeights` — the
     *  `generated-vector` variant hands it the committed table
     *  (`generatedVector/committedWeights.ts`), which ships empty. */
    generatedWeights?: GeneratedWeights;
};

/**
 * The HAND-PICKED vector — byte-for-byte the constants issue #2683 extracted
 * out of `evaluate.ts` and `search.ts`, and what the engine ran until the
 * Weight Fit (issue #3401, ADR 0124 §3) landed.
 *
 * It is not what the engine runs any more. It has two jobs now, and both are
 * the reason it stays a literal:
 *
 *  1. It is the fit's PRIOR and its LINEARISATION POINT. The fit minimises a
 *     hinge over the Eval Pairs plus `λ‖w − w0‖²` toward `w0`, and the pairs'
 *     feature basis is a derivative read AT `w0` (`verdicts/features.ts`). If
 *     `w0` were the previously fitted vector instead, every refit would
 *     regularise toward its own last answer and the weights would ratchet one
 *     trust region further from anything a human chose, forever, with the
 *     reproducibility guard unable to tell. `w0` is fixed, so
 *     `DEFAULT_EVAL_WEIGHTS` is a pure function of (this vector, the verdict
 *     corpus) and the guard re-runs it.
 *  2. It carries every NON-fittable constant — `winScore`, the caps and
 *     horizons, and every search-side knob. The fitted vector spreads this
 *     one and overrides only the fittable keys, so those constants have
 *     exactly one home and a change to `ucbC` is made here and nowhere else.
 *
 * The drift guard in `evalWeights.bot.test.ts` pins this literal: a change
 * here is a deliberate strength edit, never a silent one — and it obliges a
 * refit (`bun run fit:weights`).
 */
export const FIT_BASE_EVAL_WEIGHTS: Readonly<EvalWeights> = Object.freeze({
    winScore: 1_000_000,
    lifeWeight: 8,
    deckingHorizon: 12,
    deckingWeight: 1.5,
    // Issue #5153 — 2 × deficit², so the term's whole range (200 at the
    // loss) stays inside `materialFull` the way `deckingWeight`'s does. The
    // ten counters together cost 25 life points' worth; front-loaded the
    // other way from the poison Op valuer's flat `POISON_PER_COUNTER`
    // (`ai/opValuers.ts`, 2 × `lifeWeight` a counter): the first counter is
    // a chip (2), the tenth the game (38).
    poisonHorizon: 10,
    poisonWeight: 2,
    // Issue #9694 — 6, the energy Op valuer's `ENERGY_PER_POINT`
    // (`ai/opValuers.ts`): the counter a spell ANNOUNCES and the counter the
    // player HOLDS are one resource, so they carry one price. Below a life
    // point (`lifeWeight` 8): energy only buys what an energy card offers.
    energyWeight: 6,
    graveyardEngineWeight: 60,
    graveyardEngineCap: 5,
    graveyardEngineFraction: 0.5,
    graveyardReachFraction: 0.15,
    graveyardReachCap: 2,
    recoverableSweepFraction: 0.8,
    // 0.25 (issue #5560): a refilled hand is played out over several turns
    // and a sacrificed creature replaced within a few, so the held card is
    // credited about one turn's share of the swing. The trust region (±50%)
    // must reach the band the Wheel pair needs, measured ≤ 0.3: the 0.8 of
    // `recoverableSweepFraction` cannot (the seven-card Wheel passes on every
    // seed at 0.8, on two of five at 0.5, on one at 0.4).
    heldDifferentialFraction: 0.25,
    permanentWeight: 5,
    manaWeight: 12,
    // 10.5 since issue #4761 (was 9): the prior must sit inside the fit's own
    // `manaWeight − tappedManaWeight` band (`FIT_BANDS`, ceiling 1.5), which is
    // the window `finiteManaUseWeight` below documents — twice this premium
    // plus one margin point must stay under one charge. At 9 the prior's own
    // premium was 3, so it priced a depletion land's charge BELOW the two
    // renewable taps it replaces, every fit started from that inversion, and
    // the first verdict promotion, pushing the premium up, kept it.
    tappedManaWeight: 10.5,
    // 4 (issue #3530), bounded on BOTH sides, because the `finiteManaUses`
    // term REPLACES `manaWeight` for the source it prices rather than topping
    // it up:
    //  - ABOVE twice the usable-now premium (`manaWeight − tappedManaWeight`),
    //    or paying a two-mana cost with one charge beats tapping two renewable
    //    sources and the whole issue is unfixed. Since issue #4761 the fit
    //    band caps that premium at 1.5 and the prior sits on it, so twice it
    //    plus one margin point is exactly 4 (`evalWeights.bot.test.ts`
    //    asserts the relation on the committed vector);
    //  - and TWICE it must stay UNDER `manaWeight`, or a two-use land is worth
    //    more than a Forest that unlaps every turn forever — measured at the
    //    additive shape this replaced: a full Woodlot scored 61.0 against a
    //    Forest's 48.9, ~1.7x, which is an inversion on exactly the decks the
    //    term exists for (PR #3566 review finding 1).
    // 4 sits in the middle of that window at both the prior and the fitted
    // vector; no verdict pins it from above, which is what the regularisation
    // toward this prior is for.
    finiteManaUseWeight: 4,
    manaDevWeight: 12,
    colorCoverageWeight: 24,
    flexWeight: 6,
    flexCardCap: 3,
    combatReserveWeight: 6,
    landTempoWeight: 3,
    sourceBreadthWeight: 4,
    sourceDualPurposeWeight: 20,
    blockCautionFraction: 0.5,
    ucbC: 1.4,
    reactivePriorC: 0.5,
    rolloutEpsilon: 0.25,
    rolloutEpsilonReactive: 0.05,
    rolloutGuardrailPenalty: 0.05,
    rolloutProbeTargetSign: 0,
    rolloutIdleCastGuard: 1,
    terminalBand: 0.25,
    materialFull: 500,
    materialLinearShare: 1,
    rootHeuristicShare: 0.1,
    playbookRootWeight: 0,
    calibratedRewardK: 9.983957e-4,
    choicePriorC: 0.75,
    saturationPriorC: 4,
    visitTol: 0.15,
    outcomeEps: 0.05,
    extraTurnValue: 350,
    misdirectionWeight: 1_000_000,
    // 12: the penalty is a step function of "does the attacker hold castable
    // interaction", so the mean is a proportion, and a proportion needs only
    // enough samples to separate a deck knowledge that names the trick (every
    // world) from the blind pool's dilution (issue #2789 measured ~1 world in
    // 21 on its own board). Its cost is per CONTENDER block edge — see
    // `makeBlockDeltaLens`' measurement.
    blockWorldSamples: 12,
    // Issue #4882 — the old `LATENT_DISCOUNT`, now fitted from this prior.
    latentCreatureDiscount: 0.85,
    latentFlashCreatureDiscount: 0.85,
    // A turn's wait costs a creature in hand about what the turn from hand
    // to board already does (`latentCreatureDiscount`): a card its base
    // needs a second turn for is one more turn from attacking, blocking or
    // answering. The refit moves it from there.
    deploymentDelayDecay: 0.7,
    // Issue #11473 — the fitted `deploymentDelayDecay` when the lone wait was
    // split from it: a turn a card waits for its own mana costs what a turn
    // it queues for the hand's did. The refit moves it from there.
    deploymentLoneDecay: 0.738706,
    // A shortfall unit one zone move away (the piece in hand, or a held
    // search's find) is priced at half an untapped source's `manaWeight`,
    // two moves away at a quarter: the set is a turn off per move, and a
    // turn off is about what `latentCreatureDiscount` takes from a card.
    // The refit moves both from there.
    manaSetWeight: 12,
    manaSetDecay: 0.65,
    // Issue #5154 — three quarters of the share: a creature that cannot
    // attack still trades with what it blocks, one that cannot block still
    // carries its toughness into combat as an attacker. On a vanilla 2/2
    // (≈170) a Pacifism takes 0.75 × (30 + 28) ≈ 43, the same order as the
    // flat −30 `defender` prices for the printed keyword.
    cannotAttackShare: 0.75,
    cannotBlockShare: 0.75,
    // Issue #5363 — half a renewable mana source's price (`manaWeight` ≈ 12
    // at the prior's scale): a source pays one mana every turn it stays, a
    // tax takes one mana from one spell once. On an opponent's hand of three
    // spells a Sphere of Resistance reads 18 — the order of the `base + MV`
    // floor it replaces, so the slice moves decisions where the hand says so
    // without pinning the reward band.
    costTaxWeight: 6,
    // The deck face of the tax: one expected draw priced like one card in
    // hand, so a library of the hand's own cards adds exactly one more card
    // of tax. The refit moves it from there.
    costTaxLibraryWeight: 6,
    // Issue #3398 — chosen so today's per-Op numbers are reproduced where a
    // representative victim exists: `boardRemoval` 160 against one 2/2-worth
    // victim IS the old `DESTROY_VALUE`, `damage` 22 IS `DAMAGE_PER_POINT`,
    // and so on down the table. A re-parameterisation first; a behaviour
    // change only where the board says the victim is not a 2/2.
    latent: Object.freeze({
        damage: 22,
        cardAdvantage: 45,
        lifeSwing: 8,
        boardRemoval: 160,
        ramp: 12,
        evasion: 40,
        tempo: 55,
        disruption: 130,
        recursion: 140,
        tokens: 0.85,
        pump: 9,
        protection: 60,
        // Issue #5151 — the turns a non-creature permanent is expected to
        // survive, so a per-turn standing trigger fires this many times.
        // Eight: a sorcery-speed permanent cast around turn 2–4 of a game
        // decided around turn 10–12 sees roughly that many of its own
        // upkeeps, and few decks spend a card on a cheap artifact or
        // enchantment. Two bounds the prior must respect, both measured:
        //  - it must clear the `base + MV` floor for the SMALLEST recurring
        //    script in the catalogue AFTER the fit, or the slice stays inert
        //    (issue #5150's census): Ivory Tower, 1 life per upkeep at the
        //    `lifeSwing` price, halved by `ABILITY_SCRIPT_DISCOUNT`, against
        //    a floor of 18 for MV 1 — below ~4.8 the floor still hides it;
        //  - the corpus pulls it DOWN by about a third (6 → 3.78 at the first
        //    refit): two Verdict Lock positions cast Sylvan Library under
        //    Enchantress's Presence, and the 1-ply probe spends its one
        //    resolution on the cast trigger, leaving the Library itself on
        //    the stack worth nothing while its hand face is the whole
        //    stream (`docs/findings/5151-probe-cast-trigger-above-spell.md`).
        //    That is a missing probe step, not a verdict about recurrence,
        //    and the prior is set so the fit's answer still clears the first
        //    bound while it stands.
        recurrence: 8,
    }),
});

/**
 * The FITTED vector the engine runs — GENERATED, not authored.
 *
 * Produced by `bun run fit:weights` from `FIT_BASE_EVAL_WEIGHTS` above and the
 * FIT SIDE of the Verdict corpus — the blade registry's lowered expectations
 * (`convex/gre/ai/verdicts/registrySource.ts`) and the Verdict Lock, less the
 * held-out side (`convex/gre/ai/verdicts/heldOut.ts`, issue #3981). The
 * reproducibility guard in
 * `convex/gre/ai/__tests__/weightFit.bot.test.ts` re-runs that fit and demands
 * this exact object — the card-index lockfile discipline, so the weights in
 * code can never drift from the verdicts in git (PRD #3397 story 7).
 *
 * EDIT IT BY REFITTING, NEVER BY HAND. A weight you want moved is a Verdict
 * you have not written yet: add the position and the right move, run
 * `bun run bot:refit` (on a branch, for your tests — the PR never carries
 * it). Changing a number by hand reds the guard, which is the whole point.
 *
 * ADDING A BLADE ENTRY ALSO OBLIGES A REFIT — the registry IS the corpus, so a
 * new `moves` entry is a new verdict and the fitted vector moves with it. The
 * guard names the command when it reds.
 *
 * Only the FITTABLE keys are fitted (`verdicts/features.ts`'
 * `FITTABLE_WEIGHT_KEYS`) — they live in `./fittedEvalWeights.ts`, a whole
 * generated file the base writes after each merge (`derive:sync`, issue
 * #7653); everything else is spread from the base, so the search constants
 * have one home.
 */
export const DEFAULT_EVAL_WEIGHTS: Readonly<EvalWeights> = Object.freeze({
    ...FIT_BASE_EVAL_WEIGHTS,
    ...FITTED_EVAL_WEIGHTS,
    latent: Object.freeze({
        ...FIT_BASE_EVAL_WEIGHTS.latent,
        ...FITTED_EVAL_WEIGHTS.latent,
    }),
});

/** Reward gained per `evaluate` margin point in the OPEN band of
 *  `rewardFromValue` — `(1 − 2·terminalBand) / (2·materialFull)`, the open
 *  band's linear slope. DERIVED, never stored: a calibration vector sets
 *  `terminalBand` and `materialFull` independently, so this must always be
 *  recomputed from THEM rather than carry its own value that could drift out
 *  of sync with the two fields it is a function of. */
export function rewardPerMarginPoint(
    weights: EvalWeights = DEFAULT_EVAL_WEIGHTS
): number {
    return (1 - 2 * weights.terminalBand) / (2 * weights.materialFull);
}

/** A terminal `evaluate` magnitude dominates every material term —
 *  `weights.winScore / 2`. Derived from `winScore`, never stored, so a
 *  variant that changes `winScore` cannot leave this half stale. */
export function terminalMagnitude(
    weights: EvalWeights = DEFAULT_EVAL_WEIGHTS
): number {
    return weights.winScore / 2;
}
