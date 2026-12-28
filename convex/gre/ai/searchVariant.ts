// Search variant seam (issue #1924, map #1892 → decision #1895).
//
// The bot-vs-bot ladder compares two CONFIGURATION VARIANTS of the same engine
// in one process: `control` (production defaults, variant = null) vs
// `candidate` (one config override of difference). This module is that seam —
// a module-level "active variant" the ladder installs around each search call
// (the same install/uninstall pattern as `decisionTelemetry`'s sink), so the
// engine's signatures stay untouched and live play never pays for it.
//
// Determinism: a variant only swaps CONSTANTS consulted inside a synchronous
// `search()` call. Installing it around the call (set → search → clear in a
// `finally`) keeps the whole search — tree, rollouts, tie-breaks — under one
// consistent config, and bit-reproducibility (fixed iterations + seed) holds
// per variant.
//
// Growing the seam: a strength experiment lands as a new optional knob here
// plus one consultation at its use site in the engine, then registers a named
// entry in `LADDER_VARIANTS` so `bun run ladder --variant <name>` can A/B it.
// The knob stays until the ladder verdict lands the change as the new default
// (flag removed) or kills it.
//
// `evalWeights` (issue #2683) is the general form of that "new optional
// knob": ANY `EvalWeights` field, not just `ucbC`, can be overridden here with
// no new field and no new consultation site, because `search.ts` now threads
// the resolved vector explicitly instead of reading each constant at its own
// point of use. `resolveEvalWeights` below is the ONE place the override is
// applied — `runSearchWithTrace` calls it once per search and threads the
// result down; nothing downstream reads `getSearchVariant()` for a weight
// again. `ucbC` used to be its own dedicated field with its own read
// (`getSearchVariant()?.ucbC ?? UCB_C` at the old `ucb1`) — a second override
// path alongside this one. Retired in the same change that added
// `evalWeights`: `evalWeights.ucbC` is now the ONLY way a variant overrides
// it, so there is exactly one mechanism, not two competing ones.

import {
    DEFAULT_EVAL_WEIGHTS,
    type EvalWeights,
    type LatentWeights,
} from "./evalWeights";
import { GENERATED_COLUMN_WEIGHTS } from "./generatedVector/committedWeights";
import type { Move } from "../moves";
import type { GameState } from "../state";
import {
    ROOT_DECISION_MECHANISMS,
    ROOT_RULE_ALLOWLIST,
    type RootDecisionMechanism,
} from "./decisionTelemetry";

/** PUCT priors + first-play urgency on the MAIN action space (issue #2684).
 *
 *  Today ordinary priority moves carry `prior: 0` (`keyedMovesFor`) and are
 *  opened uniformly at random, one per iteration: with 75–90 legal moves at a
 *  main phase and a 400-iteration budget every root child gets ~5 visits
 *  before any gets a second look, so the search cannot separate close
 *  candidates. This knob gives them a real prior (the existing 1-ply rollout
 *  policy, `policyValue`) and folds unopened children into the SAME argmax as
 *  opened ones, so a promising line can be revisited before the last of 90
 *  siblings has been opened.
 *
 *  Bias, never deletion (map #1892 attack-order step 4): priors are floored
 *  strictly above zero and the PUCT term for an unopened child grows as
 *  `√(parentVisits)`, so every legal move is still opened eventually. There is
 *  NO top-K on the action space — a beam would cut sacrifice-then-payoff and
 *  combo-piece-first lines. */
export type ActionPriorConfig = {
    /** Prior source. Only `policyValue` today — the 1-ply lookahead the
     *  rollout default policy already uses (`search.ts`), so the prior and
     *  the rollout agree on what "good" means. */
    source: "policyValue";
    /** PUCT exploration weight: the bonus is `c · prior · √(parentVisits) /
     *  (1 + childVisits)`. */
    c: number;
    /** First-play-urgency REDUCTION: an unopened child's exploit estimate is
     *  the node's own mean reward minus this. It is a tunable RELUCTANCE to
     *  widen, not a ban — the unopened child still carries the same exploration
     *  term an opened sibling gets, so `fpu` only decides how much better than
     *  the node's average a fresh sibling has to look. */
    fpu: number;
};

export type SearchVariant = {
    /** Registry name — recorded in ladder JSONL headers and reports. */
    name: string;
    /** Priors + FPU on the ordinary action space (issue #2684). Absent =
     *  production behaviour, `DEFAULT_ACTION_PRIORS` (issue #8700). `null` turns
     *  them off: flat UCB1 and uniform-random expansion, the A/B control arm. */
    actionPriors?: ActionPriorConfig | null;
    /** Partial override of the production `EvalWeights` vector (issue #2683)
     *  — e.g. `{ ucbC: 0.7 }` or `{ manaWeight: 16 }`. Unset fields keep their
     *  `DEFAULT_EVAL_WEIGHTS` value; `resolveEvalWeights` does the merge.
     *
     *  `latent` (issue #3398) is itself a per-dimension record, and its
     *  override is merged PER DIMENSION rather than wholesale: a variant that
     *  sweeps `boardRemoval` alone must not blank the other eleven weights
     *  (which would leave every valuer multiplying by `undefined`). */
    evalWeights?: Partial<Omit<EvalWeights, "latent">> & {
        latent?: Partial<LatentWeights>;
    };
    /** XOR mask applied to the per-decision search seed, for the candidate
     *  seat only (issue #1929). Changes WHICH determinizations ISMCTS samples
     *  and nothing else — same policy, same budget, same rules — so it is
     *  strength-neutral in expectation by construction. Consumed by the ladder
     *  runner (`playLadderGame`), never by search.ts: it perturbs the seed
     *  handed IN, not how the search behaves. */
    searchSeedMask?: number;
    /** Open-band reward mapping (issue #1929): "calibrated" swaps the linear
     *  clip (`materialSignal`) for the fitted logistic margin → win-prob
     *  (`CALIBRATED_REWARD_K` in search.ts). Absent = production linear clip. */
    rewardMapping?: "calibrated";
    /** How the search imagines the seats it cannot see (issue #2791, PRD
     *  #2787). Absent = whatever the state it is handed already supports,
     *  which is the ONLY production path. `"blind"` forces every non-observer
     *  seat's unknown hidden slots to opaque placeholders — the live client's
     *  epistemic state — regardless of what the state actually holds. A
     *  `TrueHandModel` holds the opponent's supplied true Hand in a share of
     *  the worlds (the Arm Census). Consulted once, in `runSearchWithTrace`,
     *  and threaded into `determinize`. */
    opponentModel?: OpponentModel;
    /** Root rules turned OFF for this search (issue #3399, PRD #3397, ADR
     *  0124 §5). Each named `RootDecisionMechanism` becomes a no-op in
     *  `selectRootMove`, so the pick falls through to whatever the stage
     *  before it held. Absent/empty = production: every rule runs.
     *
     *  This is the moratorium's measuring instrument, not a strength knob. A
     *  rule is INERT when its `flipped` count is zero on the decision corpus
     *  AND the blade `must` tier stays green with it disabled — and the check
     *  is `BLADE_VARIANT=no-rule:<mechanism> bun run test:blade`, five
     *  minutes, no code edit. Only `kind: "rule"` members may appear here;
     *  the two structural mechanisms are the search's own selection and
     *  `resolveDisabledRootRules` throws on them. */
    disabledRootRules?: RootDecisionMechanism[];
    /** The FORCED GUIDE (ADR 0186, the Ceiling gate's instrument): along a
     *  bound Line, the Line's move takes the whole prior at every decision of
     *  the Bot's, in the tree and in the rollouts. Absent = production. An
     *  arm with no `line` bound forces nothing and resolves to `null`, so it
     *  runs the production search verbatim on every position that is not a
     *  Line. Never a root rule: `selectRootMove` still picks by the search's
     *  own statistics, so a forced move that loses on the engine loses. */
    forcedGuide?: ForcedGuideConfig;
    /** The visits the Playbook's root term buys (`Edge.pulledVisits`) are
     *  ADDED to the iteration budget instead of taken from the root's other
     *  moves (issue #14269): the search runs until the budget is EARNED, and
     *  never past this multiple of it. Read only when a proposal pulls.
     *  Absent = production: a bought visit spends the budget as any other. */
    playbookAddedVisitsCap?: number;
    /** κ (issue #14280): the Playbook's proposal scores `κ · pull` more in the
     *  FINAL root score every root rule reads, and competes for the pick
     *  whatever its visits (`playbookScoreTermOf`). Beside
     *  `playbookRootWeight`, which only buys visits. Never a root rule: the
     *  rules read the raised score and may still settle elsewhere. Absent =
     *  production: the proposal's score is its own. */
    playbookScoreTerm?: number;
};

/** Where a search stands on a Line (`LineGuide`): `step` is the index of the
 *  Line's next Bot decision, `replied` how many of the opponent's replies
 *  BEFORE that decision were already played. */
export type LineCursor = { readonly step: number; readonly replied: number };

/** A Line as the search reads it — the blade binds one per decision
 *  (`blade/line.ts`); the search sees moves, never matchers.
 *
 *  `lineMoveIndex` answers, at a decision of `pid` with the search at
 *  `cursor`, the index into `moves` of the move the Line plays there, or -1:
 *
 *  - for the Bot: the Line's expected move (-1 past the Line's end, with an
 *    opponent reply still unplayed, or when no offered move matches);
 *  - for the opponent: its next reply (-1 when none is pending or none of
 *    the offered moves matches it).
 *
 *  The cursor moves by fixed rules (`stepLineCursor`): the Bot playing the
 *  Line's move advances to the next decision, any other Bot move leaves the
 *  Line; the opponent playing its reply consumes it, passing with no reply
 *  offered keeps the cursor, anything else leaves the Line. Those are the
 *  rules `walkLine` plays the Line by, so "a decision of the Line" means the
 *  same thing to the search and to the test. */
export type LineGuide = {
    start: LineCursor;
    lineMoveIndex(
        state: GameState,
        pid: string,
        cursor: LineCursor,
        moves: readonly Move[]
    ): number;
};

export type ForcedGuideConfig = {
    /** `true`: off the Line a rollout ply keeps today's probing policy.
     *  `false`: off the Line a rollout ply plays a uniformly drawn move with
     *  no 1-ply probe — the ceiling of a guide that needs no simulation. */
    probes: boolean;
    /** The Line the guide forces. Bound per decision by the caller that knows
     *  which Line the position is on; unbound = nothing to force. */
    line?: LineGuide;
};

/** The forced guide one search runs under, or `null` (production, and an arm
 *  with no Line bound). */
export type ResolvedForcedGuide = { line: LineGuide; probes: boolean };

/** Resolve the forced guide for one search. Same discipline as the resolvers
 *  below: read once, at the top of `runSearchWithTrace`, threaded down. */
export function resolveForcedGuide(
    variant: SearchVariant | null
): ResolvedForcedGuide | null {
    const guide = variant?.forcedGuide;
    if (!guide?.line) return null;
    return { line: guide.line, probes: guide.probes };
}

/** The cursor after a move at a decision where the Line had a move of its
 *  own (`hasLineMove`) or none — `null` once the play left the Line.
 *  `playedLine` says whether the move played IS the Line's. The rules are
 *  `LineGuide`'s. */
export function stepLineCursor(
    cursor: LineCursor,
    isBot: boolean,
    hasLineMove: boolean,
    playedLine: boolean,
    played: Move
): LineCursor | null {
    if (isBot) {
        return hasLineMove && playedLine
            ? { step: cursor.step + 1, replied: 0 }
            : null;
    }
    if (hasLineMove && playedLine) {
        return { step: cursor.step, replied: cursor.replied + 1 };
    }
    return !hasLineMove && played.kind === "pass" ? cursor : null;
}

/** The live action-prior config (issue #8700): PUCT with a `policyValue` prior
 *  and first-play urgency. The derivation of `c` and `fpu` is on the
 *  `action-priors` entry of `LADDER_VARIANTS`, which spells out this same value
 *  so an explicit run stays nameable. */
export const DEFAULT_ACTION_PRIORS: ActionPriorConfig = {
    source: "policyValue",
    c: 0.15,
    fpu: 0.15,
};

/** The imagined-opponent modes a variant may force (issue #2791). `"blind"`
 *  removes information; `TrueHandModel` adds the one fact the engine cannot
 *  invent, so it is never a knob alone: the Hand is an input bound by the
 *  caller that holds it. A seat's decklist stays an argument
 *  (`deckKnowledge`), not a knob. */
export type OpponentModel = "blind" | TrueHandModel;

/** One seat's real hand, as Card Definition ids. */
export type SeatHand = {
    readonly playerId: string;
    readonly cardIds: readonly string[];
};

/** The Arm Census's measuring arms (PRD issue #11172): the opponent's TRUE
 *  Hand held in a fixed `share` of the determinized worlds — 1 is the
 *  Clairvoyant Arm, less is a Dose Arm — and the ordinary Determinization in
 *  the rest (`worldOpponentModel` picks the worlds). `hands` is supplied by
 *  the census harness for each position, out of band; no production path
 *  holds one (the client never receives an opponent's hand), and a model
 *  without it refuses rather than search an ordinary world under the arm's
 *  name (`resolveOpponentModel`, `determinize`). */
export type TrueHandModel = {
    readonly kind: "true-hand";
    readonly share: number;
    readonly hands?: readonly SeatHand[];
};

/** Throw unless `model` is a usable true-hand model: a share in (0, 1] and
 *  a supplied Hand. Shared by `resolveOpponentModel` and `determinize`. */
export function assertTrueHandModel(model: TrueHandModel): void {
    const { share, hands } = model;
    if (!(share > 0 && share <= 1)) {
        throw new Error(
            `true-hand opponent model: share ${share} is outside (0, 1] ` +
                `(1 = Clairvoyant Arm, less = a Dose Arm).`
        );
    }
    if (!hands || hands.length === 0) {
        throw new Error(
            `true-hand opponent model (share ${share}) selected without a ` +
                `supplied true Hand: bind \`hands\` (the census harness's ` +
                `input) before searching.`
        );
    }
}

let activeVariant: SearchVariant | null = null;

/** Install (or clear, with null) the active variant. For the ladder and the
 *  development-only Playbook trial (`src/lib/ai/playbook-trial.ts`, issue
 *  #14996); a production build never calls this, so it always runs with every
 *  knob at default. */
export function setSearchVariant(v: SearchVariant | null): void {
    activeVariant = v;
}

export function getSearchVariant(): SearchVariant | null {
    return activeVariant;
}

/** Resolve the ACTIVE `EvalWeights` vector for one search: `DEFAULT_EVAL_WEIGHTS`
 *  overridden field-by-field by `variant?.evalWeights` (issue #2683). The ONE
 *  consultation of a variant's weight overrides — called once, at the top of
 *  `runSearchWithTrace` (`search.ts`), which threads the result down as an
 *  explicit parameter through the whole search instead of leaving every
 *  constant's use site to re-read the module-global itself. `null`/undefined
 *  variant (live play, every test that doesn't install one) returns
 *  `DEFAULT_EVAL_WEIGHTS` verbatim — zero behaviour change outside a ladder
 *  run that actually sets `evalWeights`. */
export function resolveEvalWeights(variant: SearchVariant | null): EvalWeights {
    if (!variant?.evalWeights) return DEFAULT_EVAL_WEIGHTS;
    const { latent, ...flat } = variant.evalWeights;
    return {
        ...DEFAULT_EVAL_WEIGHTS,
        ...flat,
        // Per-dimension merge (issue #3398) — see `evalWeights`' doc above.
        latent: latent
            ? { ...DEFAULT_EVAL_WEIGHTS.latent, ...latent }
            : DEFAULT_EVAL_WEIGHTS.latent,
    };
}

/** Resolve the ACTIVE action-prior config for one search (issue #2684). Live
 *  play, every test that installs no variant, and every variant that does not
 *  name the knob get `DEFAULT_ACTION_PRIORS` (issue #8700); only an explicit
 *  `actionPriors: null` returns `null`, on which `search.ts` takes the flat
 *  UCB1 code path. Resolved once, beside `resolveEvalWeights`, at the top of
 *  `runSearchWithTrace`, and threaded down explicitly; nothing deeper re-reads
 *  the module-global. */
export function resolveActionPriors(
    variant: SearchVariant | null
): ActionPriorConfig | null {
    return variant?.actionPriors === undefined
        ? DEFAULT_ACTION_PRIORS
        : variant.actionPriors;
}

/** Resolve the ACTIVE opponent model for one search (issue #2791). `null` —
 *  live play, every test that installs no variant, and every other variant —
 *  leaves `determinize` on its historical per-seat branch verbatim. Resolved
 *  once, beside `resolveEvalWeights` and `resolveActionPriors`, at the top of
 *  `runSearchWithTrace`, and threaded down explicitly; nothing deeper re-reads
 *  the module-global. */
export function resolveOpponentModel(
    variant: SearchVariant | null
): OpponentModel | null {
    const model = variant?.opponentModel ?? null;
    if (model !== null && model !== "blind") assertTrueHandModel(model);
    return model;
}

/** Resolve the root rules disabled for one search (issue #3399). Same
 *  discipline as the resolvers above — read ONCE, at the top of
 *  `runSearchWithTrace`, and threaded into `selectRootMove` explicitly, so
 *  nothing deeper re-reads the module-global and a decision stays reproducible
 *  from its inputs alone. Live play and every test that installs no variant
 *  get the empty set, and an empty set costs one `Set.has` per rule per
 *  DECISION (not per iteration).
 *
 *  FAIL-LOUD on a bad member, the same rule `resolveCorpusVariant` and the
 *  blade runner's `BLADE_VARIANT` follow: a mechanism that is not a rule (or
 *  not a mechanism at all) would silently disable nothing, and "the `must`
 *  tier is green without rule X" would then be a statement about a typo. */
export function resolveDisabledRootRules(
    variant: SearchVariant | null
): ReadonlySet<RootDecisionMechanism> {
    const names = variant?.disabledRootRules;
    if (!names || names.length === 0) return EMPTY_DISABLED_RULES;
    for (let i = 0; i < names.length; i++) {
        const name = names[i];
        assertDisableableRootRule(name);
    }
    return new Set(names);
}

/** The shared empty set — production, and the default every `selectRootMove`
 *  caller that installs no variant gets. */
export const EMPTY_DISABLED_RULES: ReadonlySet<RootDecisionMechanism> =
    new Set();

/** Throw unless `name` is an allowlisted root rule that can be disabled.
 *  Exported for the blade runner, which parses the same names out of an
 *  environment variable and owes the same fail-loud reading. */
export function assertDisableableRootRule(
    name: string
): asserts name is RootDecisionMechanism {
    // Membership against the frozen LIST, not a truthiness test on the object
    // lookup: a plain object inherits `toString` / `constructor` /
    // `__proto__`, so those names would resolve to a truthy prototype member
    // and fall through to the structural branch below, which would then
    // explain that `"toString"` is "the search's own selection".
    const known = (ROOT_DECISION_MECHANISMS as readonly string[]).includes(
        name
    );
    const row = known
        ? ROOT_RULE_ALLOWLIST[name as RootDecisionMechanism]
        : undefined;
    if (!row) {
        throw new Error(
            `disabledRootRules: "${name}" is not a RootDecisionMechanism — known: ${ROOT_DECISION_MECHANISMS.join(
                ", "
            )}`
        );
    }
    if (row.kind !== "rule") {
        throw new Error(
            `disabledRootRules: "${name}" is structural (the search's own selection), not a disableable root rule`
        );
    }
}

/** The synthetic variant behind `BLADE_VARIANT=no-rule:<mechanism>[,<…>]`
 *  (issue #3399) — a per-rule blade leg without one registry entry per rule,
 *  each of which would then have to be deleted alongside its rule. Throws on any name
 *  that is not a disableable rule. */
export const NO_RULE_VARIANT_PREFIX = "no-rule:";

export function noRuleVariant(spec: string): SearchVariant {
    const names = spec
        .slice(NO_RULE_VARIANT_PREFIX.length)
        .split(",")
        .map((n) => n.trim())
        .filter((n) => n.length > 0);
    if (names.length === 0) {
        throw new Error(
            `BLADE_VARIANT "${spec}" names no rule — use ${NO_RULE_VARIANT_PREFIX}<mechanism>[,<mechanism>]`
        );
    }
    for (let i = 0; i < names.length; i++) {
        const name = names[i];
        assertDisableableRootRule(name);
    }
    return {
        name: spec,
        disabledRootRules: names as RootDecisionMechanism[],
    };
}

/** The named candidate configs `bun run ladder --variant <name>` can run.
 *
 *  A ladder run with NO variant is the control-vs-control null experiment. It
 *  necessarily returns EXACTLY 50%, and that is not a measurement: with no
 *  variant installed both seats run the identical config, so a pair's two
 *  orientations play the bit-identical game and only the candidate LABEL
 *  moves — one win and one loss per pair, by arithmetic. The 680-game run of
 *  2026-08-23 came back 20–20 in all 17 matchups, all 340 pairs agreeing on
 *  winner, turns and plies.
 *
 *  So a null run proves determinism (including across worker processes) and
 *  the absence of seat-attribution bias — worth having — but it does NOT
 *  measure the harness noise floor, as this comment used to claim. Nothing in
 *  it varies, so nothing about the variance of a REAL candidate leg follows
 *  from it.
 *
 *  The noise floor is what `placebo` below measures. Judge a candidate's win
 *  rate against THAT, never against a null run's tautological 50%. */
export const LADDER_VARIANTS: Record<string, SearchVariant> = {
    /** The noise-floor baseline (issue #1929). Same policy, same budget, same
     *  rules — only WHICH determinizations ISMCTS samples differs, so it is
     *  strength-neutral by construction and every point it scores away from
     *  50% is chaotic sensitivity: a different sampled world changes one
     *  move, which changes the position, which cascades.
     *
     *  Run it once at decision tier; its confidence interval is the band
     *  inside which a real candidate's result means nothing. Without it there
     *  is no baseline at all — a null run cannot vary (see above), so an
     *  IMPROVEMENT verdict would be unfalsifiable.
     *
     *  Why the seed and not a tiny `ucbC` nudge, which is the obvious idea:
     *  measured 2026-08-24 over 4 games, `ucbC * (1 + eps)` at eps = 1e-12,
     *  1e-9 and 1e-6 changed NOTHING — not a ply, not a winner (UCB scores
     *  are not separated that finely, so the argmax never moves). And a nudge
     *  big enough to bite would no longer be neutral: `ucbC` is a real knob
     *  that can help or hurt. The seed has no strategic content at all, which
     *  is exactly what a placebo needs. */
    placebo: {
        name: "placebo",
        // Arbitrary fixed mask — any value works; pinned so the run is
        // reproducible from its baseSeed like every other ladder run.
        searchSeedMask: 0x5bf03635,
    },

    // issue #1929 — margin → win-prob logistic fitted on the ladder corpus,
    // replacing the hand-set linear clip in the open reward band.
    "reward-calibrated": {
        name: "reward-calibrated",
        rewardMapping: "calibrated",
    },

    /** Issue #8954 / ADR 0176 — the open-band reward with a COMPRESSIVE TAIL
     *  past 0.6 of the half-band (`materialLinearShare` 0.6) instead of the
     *  base vector's hard clip: strictly monotone in the leaf margin, so a
     *  position a few creatures behind or ahead is no longer blind to what
     *  does not end the game inside the horizon. The A/B arm
     *  (`BLADE_VARIANT=reward-soft-tail`) and what `rewardTail.bot.test.ts`
     *  runs the far-behind entry under; measured, not the default (ADR 0176). */
    "reward-soft-tail": {
        name: "reward-soft-tail",
        evalWeights: { materialLinearShare: 0.6 },
    },

    /** Issue #10371 — the idle-window instant guard off: the rollout's
     *  greedy pick and random draw cast a held Instant wherever it reads
     *  best, as before the guard. The A/B leg of its Held-out Agreement. */
    "no-idle-cast-guard": {
        name: "no-idle-cast-guard",
        evalWeights: { rolloutIdleCastGuard: 0 },
    },

    /** The control arm of the Saturation Prior (issue #9095,
     *  `saturationPriorTerms` in `search.ts`): in-tree selection back to
     *  UCB1/PUCT alone, visits spread evenly over a saturated node's
     *  children. On the Caustic Bronco twin it halves `pass`'s subtree
     *  margin lead; since the horizon is read on the root's clock (ADR 0015
     *  Amendment I) it no longer flips that entry's pick. */
    "no-saturation-prior": {
        name: "no-saturation-prior",
        evalWeights: { saturationPriorC: 0 },
    },

    /** The Root Heuristic Share grid (issue #9045, PRD #9043, ADR 0177): λ,
     *  the fixed share the one-ply policy value of each root candidate holds
     *  in the root verdict (`makeRootScorer`, `search.ts`). The base vector
     *  carries the value the grid chose; these five arms are the RECORD of
     *  the measurement and the A/B legs around it — `0` is the pre-#9045
     *  Brain (the one-ply reading heard only at a starved root), the control
     *  arm of every later claim about λ. Run as
     *  `BLADE_VARIANT=root-heuristic-share-<λ> bun run test:blade` and
     *  `verdicts:pick-agreement`; the grid's numbers are in ADR 0177. */
    "root-heuristic-share-0": {
        name: "root-heuristic-share-0",
        evalWeights: { rootHeuristicShare: 0 },
    },
    "root-heuristic-share-0.1": {
        name: "root-heuristic-share-0.1",
        evalWeights: { rootHeuristicShare: 0.1 },
    },
    "root-heuristic-share-0.15": {
        name: "root-heuristic-share-0.15",
        evalWeights: { rootHeuristicShare: 0.15 },
    },
    "root-heuristic-share-0.2": {
        name: "root-heuristic-share-0.2",
        evalWeights: { rootHeuristicShare: 0.2 },
    },
    "root-heuristic-share-0.3": {
        name: "root-heuristic-share-0.3",
        evalWeights: { rootHeuristicShare: 0.3 },
    },

    /** PUCT priors + FPU on the main action space (issue #2684, map #1892
     *  attack-order step 4).
     *
     *  `c` and `fpu` are on the reward scale the tree stores (a mean reward in
     *  [0, 1]). `c = 0.15` is NOT a first guess — it is the largest swept value
     *  that keeps the whole blade `must` tier green. Sweeping
     *  c ∈ {0.05, 0.1, 0.15, 0.2, 0.4, 0.8} over the entries the knob broke:
     *  at 0.2 the bot starts chump-blocking non-lethal damage (#2147), at 0.4
     *  it stops tapping a 0-counter Everflowing Chalice, and by 0.8 it also
     *  casts Phyrexian Dreadnought with no out, declines to cast Exalted Angel
     *  face down, and mis-targets Liliana's −2.
     *
     *  The DIRECTION of those failures is the finding, and it is why a prior on
     *  this engine has to stay gentle: `policyValue` is a 1-ply lookahead, and
     *  every blade entry it breaks is one authored precisely because greedy
     *  1-ply gets it wrong. Bias the search hard toward the prior and the
     *  search re-derives the prior.
     *
     *  `fpu` changed no blade verdict at any `c` in that sweep — those boards
     *  offer 2–6 legal moves, so there is barely anything to widen INTO. It
     *  bites on the 75–90-move main phases this ticket is actually about,
     *  which is exactly where the ladder measures.
     *
     *  This is the live default since issue #8700, so as a ladder candidate it
     *  now plays itself: the A/B is `no-action-priors`. */
    "action-priors": {
        name: "action-priors",
        actionPriors: { source: "policyValue", c: 0.15, fpu: 0.15 },
    },

    /** The control arm of the action-prior A/B (issue #8700): flat UCB1 and
     *  uniform-random expansion, the selection rule live play ran before the
     *  knob became the default. Accepted by `BLADE_VARIANT`, by
     *  `DECISION_CORPUS_VARIANT` and by `verdicts:pick-agreement`. */
    "no-action-priors": {
        name: "no-action-priors",
        actionPriors: null,
    },

    /** WORKED EXAMPLE ONLY (issue #2683) — demonstrates that `evalWeights` can
     *  override a leaf-evaluator weight with no code edit ("a ladder variant
     *  can be `W_MANA: 16` with no code edit", the ticket's own example). NOT
     *  a strength claim: this refactor claims no strength, so this entry has
     *  never been run through the ladder and carries no verdict. Delete or
     *  replace it the moment a real `manaWeight` experiment needs the slot. */
    "eval-weights-demo": {
        name: "eval-weights-demo",
        evalWeights: { manaWeight: 16 },
    },

    /** A/B knob for the mana-development term (issue #2686): the candidate
     *  seat runs with `manaDevWeight` zeroed — the pre-#2686 behaviour — so a
     *  ladder run A/Bs the SHIPPED term against its absence. The issue's
     *  ladder verdict is "no regression" (the term is a preference change, not
     *  a strength claim): candidate ≈ 50% against the production default is
     *  the pass. Remove alongside the term if it is ever killed. */
    "mana-dev-off": {
        name: "mana-dev-off",
        evalWeights: { manaDevWeight: 0 },
    },
    /** A/B knob for the graveyard-reach term (issue #3042), the exact twin of
     *  `mana-dev-off` above: the candidate seat runs with
     *  `graveyardReachFraction` zeroed — the pre-#3042 behaviour, in which a
     *  graveyard was worth nothing whoever could reach it — so a ladder run
     *  A/Bs the SHIPPED term against its absence with no code edit. It is a
     *  GLOBAL leaf term, so unlike a blunder-class fix a blade pair alone
     *  cannot carry its strength claim; the verdict to look for is "no
     *  regression" (candidate not above the production default beyond the
     *  `placebo` noise floor). Remove alongside the term if it is ever
     *  killed. */
    "graveyard-reach-off": {
        name: "graveyard-reach-off",
        evalWeights: { graveyardReachFraction: 0 },
    },

    /** THE OPPONENT-MODELLING CEILING (issue #2791, PRD #2787).
     *
     *  WHAT IT MEASURES. How much of the bot's strength comes from reasoning
     *  about an opponent whose hidden cards are REAL. Knowing what a seat can
     *  still be holding is the ORACLE upper bound on opponent modelling — no
     *  belief model built from public evidence can ever beat the truth — so
     *  this number sizes the whole idea before an honest belief subsystem is
     *  scoped. A verdict inside the `placebo` band is a genuine and valuable
     *  result: it retires the belief pool before it is built.
     *
     *  WHY THE CANDIDATE IS THE BLIND ONE — the ticket asked for the opposite
     *  polarity and the ticket's premise is wrong about this harness. The
     *  ladder plays HEADLESS on the full-information `GameState`
     *  (`runHeadlessGame` hands `searchFn` the raw state, no wire projection),
     *  and the blind path `determinizeOpponent` POOLS the opponent's real hand
     *  with its real library and re-deals — so the ladder's default seat
     *  already samples worlds from the TRUE remainder, which is what
     *  `unseenRemainder` reconstructs. Handing it `deckKnowledge` on top would
     *  re-derive essentially that same multiset: hours of machine time for a
     *  verdict pinned near the noise floor by construction.
     *
     *  Two ways the ticket's arm would not be exactly null, neither of which
     *  rescues it as an experiment. (1) It would ADD reveal-class knowledge:
     *  `fillHiddenZonesFrom` keeps hand cards whose `knownTo` includes the
     *  observer, where the pooled re-deal throws that position away — and
     *  mono-black is an R1 pairing running Demonic Tutor, whose reveal stamps
     *  the tutored card known to everyone. (2) It would SUBTRACT accuracy:
     *  `unseenRemainder` deliberately does not rule out copies the observer
     *  cannot read (face-down permanents, face-down exile), so where those
     *  exist its pool is strictly WIDER than the truth the re-deal uses. Net,
     *  the ticket's arm is bounded above by the default and measures a
     *  reveal-preservation effect, not the opponent-modelling ceiling it
     *  was asked for.
     *
     *  The informative contrast is therefore the other one. Control = the
     *  ladder's oracle default; candidate = `"blind"`, which forces the
     *  imagined opponent's unknown slots to opaque placeholders and so
     *  reproduces what the LIVE client actually searches against (the wire
     *  projection fills those zones with placeholders, and a placeholder
     *  resolves to no `CardDefinition`, so the simulated opponent never casts
     *  anything again). The delta is the same quantity with the sign flipped:
     *  what blindness COSTS is what perfect knowledge is WORTH.
     *
     *  HOW TO JUDGE IT. Against the `placebo` noise floor, never against 50%.
     *  Candidate win rate inside the placebo band ⇒ opponent modelling buys
     *  nothing measurable at this budget, and the belief-pool successor is not
     *  worth building. Candidate materially BELOW the band ⇒ that gap is the
     *  ceiling a belief model could aim at, and only a fraction of it is
     *  reachable from public evidence alone.
     *
     *  RUNG. `--rung R1` (instant-speed interaction). R0 is combat and racing
     *  and holds few tricks, so it cannot show this effect at all.
     *
     *  Run: `bun run ladder --tier decision --variant opponent-blind --rung R1`.
     *
     *  NOT a blade-green candidate. "All `must` entries green with the variant
     *  ON" (`blade/runner.ts`) is an acceptance criterion for a knob that
     *  claims strength; this one deliberately REMOVES information, so a green
     *  blade suite under it would mean the entries are insensitive to the
     *  opponent model, not that the knob is safe. `placebo` is exempt for the
     *  mirror reason — it claims no strength at all. */
    "opponent-blind": {
        name: "opponent-blind",
        opponentModel: "blind",
    },
    /** The Arm Census's CLAIRVOYANT ARM (PRD issue #11172): every world holds
     *  the opponent's true Hand. The ceiling of what any reading of the Hand
     *  could be worth. Carries no Hand: the census harness binds `hands` per
     *  position, and selected as it stands it refuses. A measuring device,
     *  never a strength claim and never blade-green material. */
    clairvoyant: {
        name: "clairvoyant",
        opponentModel: { kind: "true-hand", share: 1 },
    },
    /** The Arm Census's DOSE ARMS: the true Hand in 25% / 50% of the worlds,
     *  the ordinary Determinization in the rest. Same binding as
     *  `clairvoyant`. */
    "dose-25": {
        name: "dose-25",
        opponentModel: { kind: "true-hand", share: 0.25 },
    },
    "dose-50": {
        name: "dose-50",
        opponentModel: { kind: "true-hand", share: 0.5 },
    },
    /** The rollout probe cut's TARGET-SIGN tie-break (issue #11503): between
     *  candidates of one move kind on a ply wider than `ROLLOUT_PROBE_CAP`,
     *  the one announcing fewer misdirected targets for the mover's Acting
     *  Player is kept first (`rolloutProbeCandidates`). Production keeps the
     *  first-enumerated variant, so a removal whose right target enumerates
     *  second is never probed on a wide ply. A measurement arm under ADR 0186
     *  Decision 8's freeze, never the default until the owner rules:
     *  `BLADE_VARIANT=rollout-probe-target-sign bun run test:blade`, the
     *  hosted `blade-census`, `verdicts:pick-agreement`. */
    "rollout-probe-target-sign": {
        name: "rollout-probe-target-sign",
        evalWeights: { rolloutProbeTargetSign: 1 },
    },
    /** The FORCED GUIDE (ADR 0186, the Ceiling gate): along a Line, the
     *  Line's move takes the whole prior at every Bot decision, in the tree
     *  and in the rollouts; off the Line the rollouts keep today's probing
     *  policy. The Line is bound by the blade's Line runner
     *  (`runBladeLine(line, variant)`); every other position runs the
     *  production search, so the `must` tier cannot move under it. An
     *  experiment arm, never shipped on. */
    "forced-guide": {
        name: "forced-guide",
        forcedGuide: { probes: true },
    },
    /** `forced-guide` with probe-free rollouts: a rollout ply plays the
     *  Line's move when one applies and a uniformly drawn move otherwise —
     *  the ceiling of a guide that scores a move without simulating it. */
    "forced-guide-no-probes": {
        name: "forced-guide-no-probes",
        forcedGuide: { probes: false },
    },
    /** The GENERATED VECTOR's correction (ADR 0186, Decision 1; issue
     *  #10862): the Evaluation reads the generated vector at every position
     *  and adds the committed weight table's pricing of it, the `generated`
     *  term. The committed table ships empty, so under this variant the term
     *  is computed and worth exactly zero: every Evaluation, and so every
     *  pick, is the base's, and the only difference is what a leaf costs —
     *  which is what `BLADE_VARIANT=generated-vector bun run test:blade` and
     *  the iteration-cost bench read. A fitted table reaches the Bot through
     *  this arm and no other; the base carries no table. */
    "generated-vector": {
        name: "generated-vector",
        evalWeights: { generatedWeights: GENERATED_COLUMN_WEIGHTS },
    },
    // ADR 0187 Decision 9 — the Playbook arm of its first reading on the exam
    // (issue #11347): the proposal steers the root at weight 1, the value the
    // owner fixed before the run. A search handed no Playbook is today's under
    // it; the runners hand one in (`BLADE_VERDICT_SEARCH_PLAYBOOK`,
    // `BLADE_PLAYBOOK`).
    "playbook-root-weight-1": {
        name: "playbook-root-weight-1",
        evalWeights: { playbookRootWeight: 1 },
    },
    // ADR 0187 Amendment III (issue #12048) — the calibrated arm: the pull
    // follows the store's fitted confidence above chance, and
    // `playbookRootWeight` is the pull at FULL confidence. The scale is set by
    // measurement (store side, and the held-out fifth of the `must` tier once
    // issue #12050 cuts it); these are the values measured. A Playbook handed
    // with no curve pulls nothing under them (`BLADE_PLAYBOOK_CALIBRATION`).
    // Since issue #12048 `playbook-root-weight-1` is the same arm at scale 1:
    // the first reading's uncalibrated pull is no longer expressible.
    "playbook-calibrated-scale-1": {
        name: "playbook-calibrated-scale-1",
        evalWeights: { playbookRootWeight: 1 },
    },
    "playbook-calibrated-scale-2": {
        name: "playbook-calibrated-scale-2",
        evalWeights: { playbookRootWeight: 2 },
    },
    "playbook-calibrated-scale-4": {
        name: "playbook-calibrated-scale-4",
        evalWeights: { playbookRootWeight: 4 },
    },
    // PRD issue #13792, issue #13809 — the Brain + Policy arm: the root
    // proposal is the Playbook Policy's, its pull off the margin curve, and
    // `playbookRootWeight` the pull at full confidence. The second guard: the
    // blade `must` floor read under it before any weight is proposed for
    // shipping. The blade runner refuses these without a Policy
    // (`BLADE_PLAYBOOK_POLICY`); the shipped weight stays 0.
    "playbook-policy-weight-1": {
        name: "playbook-policy-weight-1",
        evalWeights: { playbookRootWeight: 1 },
    },
    // Issue #14269 — the same pull with its bought visits added to the budget:
    // does the pull spoil the pick by starving the other moves? A measuring
    // arm, never a shipping candidate as it stands: it searches longer.
    "playbook-policy-weight-1-added-visits": {
        name: "playbook-policy-weight-1-added-visits",
        evalWeights: { playbookRootWeight: 1 },
        playbookAddedVisitsCap: 2,
    },
    // Issue #14280 — the same pull, plus the proposal's confidence in the final
    // root score. κ is the median, over the disagreements on the Playbook
    // side, of what the proposal needs to lead alone: its root-score gap to
    // the Bot's best move plus `outcomeEps`, over its pull. Set before the
    // exam was read (owner decision on the issue). A measuring arm.
    "playbook-policy-weight-1-scored": {
        name: "playbook-policy-weight-1-scored",
        evalWeights: { playbookRootWeight: 1 },
        playbookScoreTerm: 0.17,
    },
    "playbook-policy-weight-2": {
        name: "playbook-policy-weight-2",
        evalWeights: { playbookRootWeight: 2 },
    },
    "playbook-policy-weight-4": {
        name: "playbook-policy-weight-4",
        evalWeights: { playbookRootWeight: 4 },
    },
};
