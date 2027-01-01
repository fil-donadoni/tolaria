// Dominance pruning for the bot's move enumeration.
//
// The Brain used to offer — and about half the time PICK — moves whose
// resolution is a PROVABLE no-op: Damnation with no creature on either
// battlefield, Sheoldred's Edict against an opponent with no creature and no
// planeswalker, a Sandstorm Salvager activation with no token on the board, a
// Vision Charm mode that changes nothing. The reward band saturates
// (`MATERIAL_FULL`, `search.ts`), so a no-op cast and `pass` tie inside
// `OUTCOME_EPS` and the pick falls to rollout noise.
//
// The historical patch shape was another narrow root tie-break in
// `selectRootMove` (there are six). This module is the generic replacement: ONE
// per-card-agnostic seam that PROVES a move is dominated by `pass` and drops it
// from `enumerateMoves`, so the search never spends an iteration on it.
//
// ── Where it runs, and what it costs ──────────────────────────────────────
// A probe is expensive: three `cloneGameState`s and a whole-`GameState` deep
// compare, ~6× the cost of the enumeration it filters. So it is paid ONCE per
// decision — `searchWithTrace` proves the root move set, then reuses the
// verdict as a deny-set for the tree's root layer on every iteration
// (`iterate`'s `deniedRootKeys`). In-tree enumeration (`keyedMovesFor`) does
// NOT probe. Probing there measured 42.6% of a 300-iteration search's wall
// clock (1682 probed enumerations) — and since the budget is ITERATION-based
// that is not "freed iterations deepen every other line", it is a straight
// ~1.75× think-time regression.
//
// The accepted tradeoff of proving only at the root: a move that becomes
// provably futile DEEPER in the tree is still searched. That is the cheap side
// of the trade — the bot's actual PICK is a root decision, and the root layer
// is where a no-op stole visits from real lines.
// `dominanceProbeStats().probes` pins this: it is a function of the root move
// list alone, asserted equal for a 40- and a 400-iteration search.
//
// The CHOICE-level probe (`isNoOpChoiceAnswer`) is reached from a
// prior function that DOES run at every in-tree choice-node visit, so it obeys
// the same invariant by a memo instead of a deny-set: one verdict per choice
// IDENTITY per decision, held for exactly one `searchWithTrace` call. It shares
// `stats.probes`, and the guard asserts the 40-vs-400 equality on a CHOICE-node
// scenario as well as a priority-node one — a scenario without a choice node
// cannot see this seam regress (PR #1914 review finding 1).
//
// ── The proof ─────────────────────────────────────────────────────────────
// A move is dominated by `pass` when, applied and resolved to completion on a
// CLONE, the resulting position is byte-identical to the untouched baseline in
// every term except the mover's own COST: the card it spent, the mana/permanents
// it tapped, and the cast/activation bookkeeping that spending implies. Both
// battlefields, both life totals, both libraries, both graveyards, the
// opponent's hand, every counter, every continuous-effect ledger — all compared
// for exact equality. Anything short of exact equality is left to the search:
// this seam never encodes "probably not worth it".
//
// The comparison is FAIL-CLOSED by construction. It deep-compares the WHOLE
// `GameState` and subtracts a short, explicit ignore list; a `GameState` field
// added tomorrow is compared by default, so the worst a new field can do is make
// the pruner more conservative (offer a move it could have dropped) — never
// prune a move that does something.
//
// ── The second shape: marked damage that cannot become lethal ─────────────
// Exact equality has one named exception. Damage marked on a creature that
// survives it is removed at cleanup (CR 514.2), so a move whose ONLY lasting
// difference is such damage is dominated too, provided nothing can turn that
// damage lethal first. `forgiveMarkedDamage` takes the damage back off the
// settled probe (and nothing else: a deathtouch mark, an infect counter, a
// damage history on a permanent source all still differ), the compare runs
// again, and `transientDamage.ts` then asks the three things that could
// finish the creature: combat still to come, another announcement the mover
// has available, a triggered ability or a damage replacement on the
// battlefield. Each fails closed. The reading needs the mover's move list in
// the settled position, which this module cannot import, so it is proved only
// when `enumerateMoves` hands its own enumerator in; every other caller gets
// the exact proof alone.
//
// ── The third shape: life the mover lost and nothing else ─────────────────
// A resolution whose only lasting difference is the MOVER's own life total,
// lower (CR 119.3), with the per-turn life-lost tally raised by the same
// amount, harms its caster and buys nothing: a hand strip aimed at an empty
// hand that charges its caster life. `forgiveOwnLifeLoss`
// puts the life and the tally back on the settled side before the compare,
// on the move-level probe only (`isDominatedDelta`; the choice-level and
// sacrifice-payment readings are unchanged). Every other player's life,
// every gain, and any trigger the loss set off are still compared: a
// "whenever you lose life" trigger resolves inside the probe and differs on
// its own, and a mover the loss killed differs in `gameOver`. Accepted
// narrowing: a condition that reads the mover's life total or its life-lost
// tally LATER (an intervening-if at a later step, CR 603.4) is not seen, so
// losing life purely to turn one on is prunable, the revolt trade below.
//
// ── Guards ────────────────────────────────────────────────────────────────
//   * `pass` is never a candidate, so the `moves.length` floor in
//     `enumerateMoves` can never be emptied.
//   * A land drop and any spell that puts a PERMANENT onto the battlefield are
//     never probed — board presence is a real delta (and free development is
//     already the ADR 0020 §1 root rule's business).
//   * Nothing is probed while a `pendingChoice` / `pendingCast` /
//     `pendingTarget` / `pendingActivation` is live — those windows return early
//     from `enumerateMoves` anyway.
//   * Mana abilities (`useStack: false`) are never probed: they never touch the
//     stack, so there is nothing for the probe to resolve.
//   * The mover's MANA POOL is compared, not ignored: the
//     probe never credits or debits the pool, so a difference there is mana the
//     RESOLUTION made. A ritual is never prunable.
//   * An activated ability whose cost is anything other than tap + mana (or a
//     loyalty minus) is never probed — a sacrifice / discard / exile / life /
//     counter cost can itself be the payoff (a death trigger, a graveyard filler),
//     and the probe models costs only coarsely.
//   * The SAME gate on the cast side: a spell that
//     declares `additionalCosts` (CR 118.3-5 / 601.2f), pays Phyrexian life
//     (CR 107.4f) or has delve (CR 702.66) is never probed. `applyProbeCast`
//     pays none of those, so a spell whose whole value IS the payment — LEA
//     Sacrifice / ICE Burnt Offering, whose `getAdditionalSacrificeMv()` reads
//     the un-snapshotted pick and returns `undefined` — resolves to nothing in
//     the probe and would be "proved" dominated.
//   * The probe is pure: it runs on `cloneGameState` clones and never touches
//     the caller's state. A re-entrancy latch stops a probe from probing.
//
// ── Documented narrowings ─────────────────────────────────────────────────
// The probe pays costs coarsely (tap plan marks sources tapped — the SAME
// function `applyMoveInSearch`/`applyMoveForSearch` use, `applyTapPlanInSearch`
// — but under `pool: "keep"`, so the floating mana the plan drew is NOT
// debited here as it is in the tree; this is precisely what makes a pool
// DIFFERENCE attributable to the resolution), and
// does not emit ABILITY_ACTIVATED (`recordActivation` is private to `game.ts`).
// It DOES emit SPELL_CAST and flush the resulting cast triggers, so a
// Guttersnipe-style "whenever you cast" payoff is seen and blocks the prune.
// Storm counters (`spellsCastThisTurn`, global and per-player) are on the ignore
// list: they move on every cast, so counting them would make nothing prunable.
// A cast whose ONLY value is raising the storm count is therefore prunable —
// accepted, and the storm payoff itself (a cast trigger) is not affected.
// The record of the last spell cast (`lastSpellCastThisTurn`) joins them for
// the same reason: every cast rewrites it, so a cast whose only value is
// changing which colours a last-spell colour lock forbids is prunable too.
//
// The self-sacrifice ACTIVATION cost buys two narrowings of the
// same shape, and they are narrowings rather than echoes: both are real, small
// payoffs, forgiven because the cost raises them on EVERY member of the class,
// so comparing either would make nothing in the class provable.
//   * The sacrificed source lands in the mover's GRAVEYARD, and `normalize`
//     strips it from both sides. So an activation whose only value is putting
//     that card in the graveyard — reanimator fuel, threshold, delve, a
//     Tarmogoyf-shaped board — is prunable. Exactly the storm-count trade one
//     paragraph up. What is NOT affected is any payoff the departure TRIGGERS:
//     the probe pays through `removePermanentTo`, so a death trigger resolves
//     inside the probe and blocks the prune on its own.
//   * The departure sets `permanentYouControlledLeftThisTurn` on the mover,
//     which is what revolt reads — an ability word with no rules entry of its
//     own (CR 207.2c), Fatal Push's gate. Also stripped, so sacrificing purely
//     to turn revolt on is prunable too.
//   * A resolution that exiles the mover's OWN graveyard
//     (CR 406.2) takes the just-sacrificed source on to exile, raising the
//     mover's "a card left your graveyard this turn" tally by one. The source
//     is accepted in exile and that one departure is un-counted, so exiling
//     nothing but the spent source purely to raise the tally (an intervening-if
//     reading it, CR 603.4) is prunable too; any OTHER card the resolution
//     exiled is still a zone difference, and a leaves-the-graveyard trigger
//     still resolves inside the probe and blocks the prune on its own.
// All are accepted, and each is worth exactly one card's worth of value in
// positions the search can reach a turn later anyway; the alternative is a
// prune that never fires.

import { choiceStackItem } from "../choiceStackItem";
import { findCardInAnyZone, findPermanent } from "../lookup";
import type {
    CardInstanceState,
    GameState,
    PendingChoice,
    StackItem,
} from "../state";
import {
    emitSpellCastEvent,
    getStaticAdditionalSacrifices,
    processPendingActionTriggers,
    removeFromZone,
    removePermanentTo,
    resolveTopOfStack,
} from "../state";
import { checkStateBasedActions } from "../sba";
import { cloneGameState } from "../clone";
import { sacrificeSourceSnapshot } from "../sacrificeChoice";
import { isCreature, isLand, PERMANENT_TYPES } from "../constants";
import { getEffectivePT, STATIC_EFFECT_CTX } from "../layers";
// Issue #4444 — the search's ONE coarse mana payment, shared with both search
// appliers. A leaf module, so it keeps this one off `moves.ts`' runtime import
// graph. It pays every leg a mana tap carries (sacrifice, counters, exert), and
// `isNoOpDelta` forgives the TAP plus one more leg: a PLAIN sacrifice-for-mana
// source ("{T}, Sacrifice this: add mana", a payment that triggers nothing) is
// spent cost (`sacrificedManaSourcesSpent`). Any other source in the graveyard
// and a depletion land's spent counters still read as a delta, so a cast paid
// that way is never proved dominated — the fail-safe direction, since a move
// left unpruned is still scored by the search.
import { recordsManaSpentToCast } from "../../cards/entersWith";
import {
    applyTapPlanInSearch,
    searchCastManaSpent,
    searchCastManaSpentByColor,
    searchRestrictedXManaOwedStamp,
    searchTapSacrificingAbility,
    type SearchTapPlanEntry,
} from "../searchTapPlan";
import type { ActivatedAbility } from "../../cards/types";
import { tryGetDefinition } from "../../cards";
import { genericFuelOf } from "../payWith";
// CR 307.1 / 117.1a / 601.3a (issue #2473) — the shared cast-timing snapshot
// predicate. `phases.ts` is a leaf engine module here (it is neither
// `search.ts` nor `applyMove.ts`, so this module still stays off `moves.ts`'
// runtime import graph) and the call sits inside a function body, so the
// state.ts↔phases.ts cycle is never touched at module-evaluation time.
import { wasCastOffSorceryTiming } from "../phases";
import { applyCastModeCharacteristics } from "../castMode";
import { choiceCandidates } from "./choiceCandidates";
import { MAX_CHOICE_BRANCH_WORK, MAX_CHOICE_DEPTH } from "./choiceDepth";
import {
    applyMayPaySubmit,
    applyPendingChoiceSubmit,
} from "../pendingChoiceSubmit";
// Type-only: erased at compile time, so `moves.ts` importing this module back
// is NOT a runtime import cycle.
import type { Move } from "../moves";
import { assertNever } from "../assertNever";
import { announcedModeFields } from "../modeSelection";
import {
    markedDamageCannotBecomeLethal,
    type MoveEnumerator,
} from "./transientDamage";
import { functionsInExile } from "./exileWaitingPayoff";

/** Bound on stack resolutions per probe branch. A spell plus its triggers
 *  settles well inside this; anything deeper is unprovable, not pruned. */
const MAX_SETTLE_STEPS = 8;
/** Bound on branches opened per mid-resolution choice. `CHOICE_TOP_K` is 8, so
 *  this admits every choice the search itself would consider. */
const MAX_CHOICE_BRANCHES = 8;
// Bound on nested mid-resolution choices: `MAX_CHOICE_DEPTH`, shared with the
// search's payoff probes (`ai/choiceDepth.ts`). It used to be the local
// constant `1`, and its own comment named Vision Charm as "the shape that
// occurs" — but that card's land-type mode takes TWO nested option choices, so
// the recursion hit the cap on the second one and returned "not provably
// futile" on precisely the case it was written for (issue #3194). The bound is
// now MEASURED from the catalogue, and `MAX_CHOICE_BRANCH_WORK` bounds the work
// separately, so a deeper bound cannot multiply into a `branches ^ depth`
// probe.

/** Re-entrancy latch. The probe drives real resolution, which can reach code
 *  that enumerates moves; without this a probe could probe itself. */
let probing = false;

/** Branch expansions left in the CURRENT probe (issue #3194). Reset at each
 *  probe entry and spent by `branchesAll`'s recursion, so the work one
 *  proof may cost is bounded independently of how deep `MAX_CHOICE_DEPTH`
 *  lets it go. Exhausting it answers "not provably futile" — the same
 *  fail-open direction the depth cap already took. */
let branchWorkLeft = 0;

/** Work accounting, for the two things about this module that must stay pinned.
 *
 *  `probes` — how many probes actually RAN (past every cheap gate). A probe is
 *  three `cloneGameState`s plus a whole-`GameState` deep compare, the single
 *  dominant cost here, so its COUNT is what a cost guard should assert on:
 *  unlike a wall-clock budget it is deterministic and machine-independent.
 *  `search.ts` probes ONCE per search (at the root, `searchWithTrace`) and the
 *  guard fails if that ever starts scaling with the iteration budget again
 *  (issue #1905 review finding 3).
 *
 *  `choiceBranches` — how many mid-resolution CHOICE branches the all-branches
 *  quantifier opened. A test asserting only the verdict can't tell "every mode
 *  proved a no-op" from "the probe never reached a choice at all"; this counter
 *  is what makes the quantifier's coverage observable (review finding 2). */
let stats = { probes: 0, choiceBranches: 0 };

/** Work done since {@link resetDominanceProbeStats}. Test/diagnostic seam. */
export function dominanceProbeStats(): {
    probes: number;
    choiceBranches: number;
} {
    return { ...stats };
}

/** Zero the counters. Test/diagnostic seam. */
export function resetDominanceProbeStats(): void {
    stats = { probes: 0, choiceBranches: 0 };
}

// ---------------------------------------------------------------------------
// Public seam
// ---------------------------------------------------------------------------

/** What the ANNOUNCEMENT ITSELF spent, and which the compare therefore reads as
 *  a COST PAID rather than as a state delta — the same distinction the tap
 *  forgiveness already draws ("tapping is a cost, untapping is a delta").
 *
 *  Two members, because the bot announces at two sites and they spend different
 *  things (CR 601.2h / 602.2b):
 *
 *   * `cardId` — a CAST spell's card: the mover's hand on the baseline, their
 *     graveyard or exile on the probe.
 *   * `permanents` — every permanent the payment SACRIFICED (CR 118.1 /
 *     701.21): the mover's battlefield on the baseline, their graveyard on the
 *     probe. An activation's own "Sacrifice this permanent:" leg (issue #3424),
 *     and each mana source the tap plan sacrifices to pay (Black Lotus, a
 *     Treasure — {@link sacrificedManaSourcesSpent}, issue #10830).
 *
 *  `wasToken` marks a token, which ceases to exist once the payment puts it
 *  in the graveyard (CR 111.7 / 704.5d), so the probe side finds it nowhere.
 *  `wasCreature` records whether a departure ALSO bumped `deathsThisTurn` —
 *  the one of its three side effects that only a creature raises. All three are
 *  dropped in {@link normalize}; the reasons, and the two that are narrowings
 *  rather than echoes, are in the module header. */
type SpentPermanent = { id: string; wasCreature?: boolean; wasToken?: boolean };

type SpentCost = {
    cardId?: string;
    permanents?: readonly SpentPermanent[];
};

/** What `move` spends as a COST, for {@link SpentCost}. A cast spends its card;
 *  an activation its own source when its cost sacrifices it; either, every
 *  mana source its tap plan provably spends by sacrificing it. Anything else —
 *  a victim named by a `sacrificeFilter`, a discard, a life payment — is
 *  refused outright by {@link isProbeEligibleMove} and never reaches here. */
function spentCostOf(state: GameState, pid: string, move: Move): SpentCost {
    if (move.kind !== "cast-spell" && move.kind !== "activate-ability") {
        return {};
    }
    const own =
        move.kind === "activate-ability" ? ownSacrificeOf(state, move) : null;
    const permanents = [
        ...(own ? [own] : []),
        ...sacrificedManaSourcesSpent(state, pid, move.tapPlan ?? []),
    ];
    return {
        ...(move.kind === "cast-spell" ? { cardId: move.cardInstanceId } : {}),
        ...(permanents.length > 0 ? { permanents } : {}),
    };
}

/** An activation's own self-sacrifice leg (CR 118.1 / 701.21, "Sacrifice this
 *  permanent:"), or null when its cost does not sacrifice its source. */
function ownSacrificeOf(
    state: GameState,
    move: Extract<Move, { kind: "activate-ability" }>
): SpentPermanent | null {
    const source = findPermanent(state, move.cardInstanceId);
    if (!source) return null;
    if (!abilityOf(source, move.abilityId)?.cost.sacrifice) return null;
    return {
        id: source.id,
        ...spentPermanentFlags(source),
    };
}

/** The {@link SpentPermanent} flags read off the permanent before it is paid. */
function spentPermanentFlags(
    card: CardInstanceState
): Omit<SpentPermanent, "id"> {
    return {
        ...(isCreature(card) ? { wasCreature: true } : {}),
        ...(card.isToken ? { wasToken: true } : {}),
    };
}

/** The keys a mana ability may carry and still be forgiven as a plain
 *  sacrifice-for-mana cost: a fixed or chosen output and nothing else. Any
 *  other key — a rider (damage, a delayed trigger, a depletion counter), an
 *  extra mana-ability effect, a spending restriction, an activation window or
 *  condition — is refused, and so is any key added to `ActivatedAbility`
 *  tomorrow: fail-closed by construction, like the whole-state compare. */
const PLAIN_SACRIFICE_MANA_ABILITY_KEYS: ReadonlySet<string> = new Set([
    "id",
    "oracleText",
    "cost",
    "useStack",
    "manaChoices",
    "manaProduced",
    "effect",
    "effects",
    "aiEffects",
]);

/** Is `ability` a mana ability whose WHOLE activation is "{T}, Sacrifice this:
 *  add this mana"? Cost legs only `tap` and `sacrifice`; output a static
 *  `manaChoices` list or a fixed `manaProduced`. An `effect` / `effects` body
 *  is admitted only beside `manaChoices`, where the engine never runs it (the
 *  choice branch adds the chosen `ManaCost` directly, `sharedTokens.ts`'
 *  Treasure); beside a fixed output it could do anything, so it is refused. */
function isPlainSacrificeManaAbility(ability: ActivatedAbility): boolean {
    if (ability.useStack) return false;
    if (ability.cost.sacrifice !== true) return false;
    const costKeys = Object.keys(ability.cost);
    for (let i = 0; i < costKeys.length; i++) {
        const key = costKeys[i];
        const value = (ability.cost as Record<string, unknown>)[key];
        if (value === undefined) continue;
        if (key !== "tap" && key !== "sacrifice") return false;
    }
    const keys = Object.keys(ability);
    for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        if (
            (ability as unknown as Record<string, unknown>)[key] === undefined
        ) {
            continue;
        }
        if (!PLAIN_SACRIFICE_MANA_ABILITY_KEYS.has(key)) return false;
    }
    const hasBody =
        ability.effect !== undefined || ability.effects !== undefined;
    if (ability.manaChoices && ability.manaChoices.length > 0) return true;
    return ability.manaProduced !== undefined && !hasBody;
}

/** The mana sources `tapPlan` SACRIFICES to pay (CR 605.1a), as spent cost —
 *  issue #10830. Leaving the battlefield is part of paying, exactly as a land
 *  turning sideways is, so a cast or activation whose resolution does nothing
 *  is dominated by `pass` whatever its sources are.
 *
 *  Two halves to the argument, each fail-closed:
 *
 *   * The departure buys nothing. The sources are sacrificed together on a
 *     clone through `removePermanentTo` — the engine's own choke point, every
 *     event, trigger and replacement — then triggers are flushed (CR 603.3b)
 *     and state-based actions checked, and the result must be the baseline
 *     but for the sources themselves (`isNoOpDelta`): the reading
 *     {@link isSelfSacrificePaymentPureLoss} gives the ability's own leg. A
 *     death or "artifact put into a graveyard" trigger, a replacement sending
 *     a source elsewhere, is a payoff and keeps every source unforgiven.
 *     (The search's coarse payment, `applyTapPlanInSearch`, moves the source
 *     with `moveCard` and fires nothing, which is why the probe alone could
 *     not see such a payoff.)
 *   * The surplus buys nothing. A burst source makes more than the payment
 *     needs (Black Lotus's leftover two), and that mana floats until the step
 *     ends (CR 106.4). The probe never credits the pool, so the surplus is not
 *     compared; it is forgiven on the CR 605.3a argument: `pass` keeps the
 *     same source untapped, and a mana ability can be activated whenever its
 *     controller has priority or is paying, so at every moment the floating
 *     surplus could be spent the kept source makes the same mana. That holds
 *     only for a source whose activation carries nothing a later moment could
 *     refuse or that the activation itself does besides making mana — so
 *     {@link isPlainSacrificeManaAbility} admits the plain shape alone, and
 *     any other source is left unforgiven (its departure still reads as a
 *     delta, and the move stays searchable).
 *
 *  Pure: `state` is never mutated. A throw forgives nothing. */
function sacrificedManaSourcesSpent(
    state: GameState,
    pid: string,
    tapPlan: readonly SearchTapPlanEntry[]
): SpentPermanent[] {
    if (tapPlan.length === 0) return [];
    const mover = state.players.find((p) => p.id === pid);
    if (!mover) return [];
    const spent: SpentPermanent[] = [];
    for (let i = 0; i < tapPlan.length; i++) {
        const tap = tapPlan[i];
        const src = mover.battlefield.find((c) => c.id === tap.cardInstanceId);
        if (!src || spent.some((s) => s.id === src.id)) continue;
        const ability = searchTapSacrificingAbility(state, pid, src, tap);
        if (!ability) continue;
        if (!isPlainSacrificeManaAbility(ability)) return [];
        spent.push({ id: src.id, ...spentPermanentFlags(src) });
    }
    if (spent.length === 0) return [];
    try {
        const paid = cloneGameState(state);
        for (let i = 0; i < spent.length; i++) {
            removePermanentTo(paid, spent[i].id, "graveyard", "sacrifice");
        }
        processPendingActionTriggers(paid);
        checkStateBasedActions(paid);
        return isNoOpDelta(state, paid, pid, { permanents: spent })
            ? spent
            : [];
    } catch {
        return [];
    }
}

/** True when `move` is PROVABLY dominated by `pass` for `pid`: applying and
 *  fully resolving it changes nothing but the mover's own cost. Pure — `state`
 *  is never mutated. Conservative: any doubt returns `false`.
 *
 *  With `enumerate` — the mover's move list in a position, handed in by the
 *  enumerator that calls this — a second shape is provable: the only lasting
 *  difference is damage marked on creatures that survive it, and nothing can
 *  make that damage lethal before cleanup removes it (`transientDamage.ts`).
 *  Without it only the exact no-op is. */
export function isDominatedNoOpMove(
    state: GameState,
    pid: string,
    move: Move,
    enumerate?: MoveEnumerator
): boolean {
    if (probing) return false;
    if (move.kind !== "cast-spell" && move.kind !== "activate-ability") {
        return false;
    }
    if (state.gameOver) return false;
    // Mid-flight continuations: `enumerateMoves` returns [] in these windows
    // anyway, but the seam is public — keep it honest on its own.
    if (
        state.pendingCast ||
        state.pendingTarget ||
        state.pendingActivation ||
        state.pendingCompanionPay ||
        (state.pendingChoices?.length ?? 0) > 0
    ) {
        return false;
    }
    if (!state.players.some((p) => p.id === pid)) return false;
    // The cheap SHAPE gate is part of the proof, not merely an optimisation:
    // it is what refuses every move whose cost the probe models too coarsely
    // to be sound (additional costs, sacrifice/discard/life activation costs).
    // `enumerateMoves` calls it first and the second call is ~free, but this
    // seam is exported — running it here keeps the public entry point sound on
    // its own instead of only when paired with the right caller.
    if (!isProbeEligibleMove(state, pid, move)) return false;

    probing = true;
    stats.probes++;
    try {
        const baseline = state;
        const probe = cloneGameState(state);
        const spent = spentCostOf(state, pid, move);
        const applied =
            move.kind === "cast-spell"
                ? applyProbeCast(probe, pid, move)
                : applyProbeActivation(probe, pid, move);
        if (!applied) return false;
        branchWorkLeft = MAX_CHOICE_BRANCH_WORK;
        const damageReading =
            probeModelsWholeAnnouncement(move) &&
            !announcesDivision(state, move)
                ? enumerate
                : undefined;
        return branchesAll(probe, baseline, pid, 0, (settled) =>
            isDominatedDelta(baseline, settled, pid, spent, damageReading)
        );
    } catch {
        // A probe that throws proves nothing. Never let it change legality.
        return false;
    } finally {
        probing = false;
    }
}

/** Does paying `move`'s self-sacrifice leg ALONE change nothing but the cost?
 *  (Issue #10220.)
 *
 *  The payment half of {@link isDominatedNoOpMove}'s self-sacrifice reading
 *  (issue #3424), for a caller that has already proved the RESOLUTION buys
 *  nothing by its own argument (`isFutileThisTurnMove`'s "no threat now").
 *  The leg is paid exactly as `applyProbeActivation` pays it — through
 *  `removePermanentTo`, triggers flushed (CR 603.3b), state-based actions
 *  checked — and the result compared with `isNoOpDelta` under the same
 *  {@link SpentCost} forgiveness: the source moving from the battlefield to
 *  the graveyard is the cost, anything else is a payoff. A leaves-the-
 *  battlefield or death trigger lands on the stack and registers as a delta;
 *  a source a replacement sends elsewhere (exile) fails `normalize`.
 *
 *  Only a printed `sacrifice: true` leg on the mover's own source is read —
 *  the cost shape `spentCostOf` forgives. The graveyard-filler and revolt
 *  narrowings in the module header apply unchanged. Fail-closed: anything
 *  unprovable, a re-entrant call or a throw answers `false`. */
export function isSelfSacrificePaymentPureLoss(
    state: GameState,
    pid: string,
    move: Move
): boolean {
    if (probing) return false;
    if (move.kind !== "activate-ability" || state.gameOver) return false;
    const source = findPermanent(state, move.cardInstanceId);
    if (!source || source.controllerId !== pid) return false;
    if (abilityOf(source, move.abilityId)?.cost.sacrifice !== true) {
        return false;
    }
    const own = ownSacrificeOf(state, move);
    if (own?.id !== source.id) return false;
    const spent: SpentCost = { permanents: [own] };
    probing = true;
    try {
        const probe = cloneGameState(state);
        removePermanentTo(probe, source.id, "graveyard", "sacrifice");
        processPendingActionTriggers(probe);
        checkStateBasedActions(probe);
        return isNoOpDelta(state, probe, pid, spent);
    } catch {
        return false;
    } finally {
        probing = false;
    }
}

/** The fields of an announcement the probe carries onto its stack item
 *  (`applyProbeCast` / `applyProbeActivation`). */
const PROBED_CAST_FIELDS: ReadonlySet<string> = new Set([
    "kind",
    "cardInstanceId",
    "targets",
    "confirmTargets",
    "tapPlan",
    "chosenX",
    "chosenModeIds",
    "modeTargetCounts",
]);
const PROBED_ACTIVATION_FIELDS: ReadonlySet<string> = new Set([
    "kind",
    "cardInstanceId",
    "abilityId",
    "targets",
    "confirmTargets",
    "tapPlan",
    "chosenX",
]);

/** Whether the probe resolves `move` as announced: it sets no field the probe
 *  drops. A kicker, a buyback, an alternative cost or a cost pick changes what
 *  the resolution DOES, and the probe resolves the plain announcement.
 *
 *  The exact proof tolerates that: an under-modelled probe does less, and a
 *  move whose plain form is a no-op is refused by the eligibility gate where
 *  the dropped payment can be the payoff. The marked-damage shape cannot — a
 *  kicked burn spell probed unkicked marks less damage than it deals, and
 *  "less than lethal" is the very thing that shape proves. */
function probeModelsWholeAnnouncement(move: Move): boolean {
    const probed =
        move.kind === "cast-spell"
            ? PROBED_CAST_FIELDS
            : move.kind === "activate-ability"
              ? PROBED_ACTIVATION_FIELDS
              : undefined;
    if (!probed) return false;
    return Object.entries(move).every(
        ([key, value]) => value === undefined || probed.has(key)
    );
}

/** Whether `move` announces a division among its targets (CR 601.2d): the
 *  split is chosen at announcement and a `Move` does not carry it, so the
 *  probe resolves some other split than the one the real cast would. Read off
 *  every target slot of the spell or ability; an unresolvable one answers
 *  `true`, the direction that proves nothing. */
function announcesDivision(state: GameState, move: Move): boolean {
    if (move.kind !== "cast-spell" && move.kind !== "activate-ability") {
        return true;
    }
    const card = findCardInAnyZone(state, move.cardInstanceId);
    if (!card) return true;
    type Slots = {
        targetRequirement?: unknown;
        additionalTargetRequirements?: readonly unknown[];
        modes?: readonly Slots[];
    };
    const site: Slots | undefined | null =
        move.kind === "cast-spell"
            ? tryGetDefinition((card.card as { id?: string }).id ?? "")
            : abilityOf(card, move.abilityId);
    if (!site) return true;
    const divides = (slots: Slots): boolean =>
        [
            slots.targetRequirement,
            ...(slots.additionalTargetRequirements ?? []),
        ].some(
            (req) =>
                (req as { divideAsChosen?: unknown } | undefined)
                    ?.divideAsChosen !== undefined
        ) || (slots.modes ?? []).some(divides);
    return divides(site);
}

/** Is `move` an announcement that can reach NOTHING but the mover's own side,
 *  and whose own "do nothing" answer is among the branches it may choose?
 *  (Issue #3194.)
 *
 *  {@link isDominatedNoOpMove} asks whether EVERY branch is futile, and one
 *  useful branch is enough to keep the move. That is right for a legality-side
 *  prune and wrong as the only question: a mode whose branches all touch the
 *  mover's own board, one of which does nothing at all, is not provably a
 *  no-op — the bot may still choose the branch that re-types its own sole mana
 *  source — yet nothing it can reach beats simply not casting it. So this is
 *  the same probe with the two quantifiers the SELECTION side needs:
 *
 *    * EVERY branch leaves everything but the mover's own player record
 *      exactly as it was (so the announcement cannot touch the opponent, any
 *      shared ledger, or the board at large), and
 *    * SOME branch is a full no-op (`isNoOpDelta` — the announcement's own "do
 *      nothing" option is genuinely reachable).
 *
 *  The second half is what separates this from a tutor. Demonic Tutor, Entomb,
 *  Preordain and a positive-X Green Sun's Zenith all reach only the mover's own
 *  zones and all read as a material LOSS (a card and mana spent for a payoff
 *  priced in a hidden zone) — but not one of them has a branch that does
 *  nothing, so none is confused with the shape this answers. A move with no
 *  choice at all is admitted only when it IS that no-op, which is the verdict
 *  `isDominatedNoOpMove` already gives it.
 *
 *  Fail-closed like its sibling, and in the direction that matters: `true`
 *  makes a caller demote or hold a legal cast, so every unprovable path — an
 *  unsettled stack, a choice the mover does not own, the depth cap, the work
 *  budget, a throw — answers `false`. */
export function isSelfConfinedFutileMove(
    state: GameState,
    pid: string,
    move: Move
): boolean {
    if (probing) return false;
    if (move.kind !== "cast-spell" && move.kind !== "activate-ability") {
        return false;
    }
    if (state.gameOver) return false;
    if (
        state.pendingCast ||
        state.pendingTarget ||
        state.pendingActivation ||
        state.pendingCompanionPay ||
        (state.pendingChoices?.length ?? 0) > 0
    ) {
        return false;
    }
    if (!state.players.some((p) => p.id === pid)) return false;
    if (!isProbeEligibleMove(state, pid, move)) return false;

    probing = true;
    stats.probes++;
    try {
        const baseline = state;
        const probe = cloneGameState(state);
        const spent = spentCostOf(state, pid, move);
        const applied =
            move.kind === "cast-spell"
                ? applyProbeCast(probe, pid, move)
                : applyProbeActivation(probe, pid, move);
        if (!applied) return false;
        branchWorkLeft = MAX_CHOICE_BRANCH_WORK;
        const seen = { sawNoOpBranch: false };
        const confined = branchesTouchOnlyMover(
            probe,
            baseline,
            pid,
            spent,
            0,
            seen
        );
        return confined && seen.sawNoOpBranch;
    } catch {
        return false;
    } finally {
        probing = false;
    }
}

/** CR 606.4 — the tick-up loyalty activations in `moves` that a SIBLING
 *  loyalty ability of the same permanent dominates (issue #8729).
 *
 *  {@link isProbeEligibleMove} refuses every loyalty cost of zero or more,
 *  because against `pass` the tick IS a payoff: a +1 whose target is already
 *  what the ability makes it still buys a counter. Against a sibling it buys
 *  nothing. CR 606.3 lets the permanent activate ONE loyalty ability a turn, so
 *  the siblings are alternatives to each other, and a sibling whose cost puts
 *  at least as many counters on and whose resolution changes something leaves
 *  the mover with everything the tick-only activation would, and more.
 *
 *  So a move is returned when, for some permanent with two or more loyalty
 *  activations in `moves`:
 *
 *    * it is a loyalty activation with cost >= 0 whose settled position is
 *      OBSERVABLY the baseline (`isNoOpDelta`'s `"observable"` reading: the
 *      probe never pays the loyalty cost, so "the baseline" here means "the
 *      baseline but for its own tick"), on EVERY branch, and
 *    * a move of a DIFFERENT ability of the same permanent, also in `moves`,
 *      costs at least as much and changes the observable position on every
 *      branch.
 *
 *  The compare is observable rather than exact for the reason the ledger is
 *  ledger: re-applying "loses all abilities and becomes a 3/3 Elk" to an Elk
 *  appends a new ability-loss hold, a new type-line hold, a new 7b entry and
 *  fresh layer timestamps, and changes no characteristic. Those are stripped
 *  and replaced by the characteristics they produce; an Elk that gained an
 *  ability or a P/T-setting effect AFTER the first application loses it to
 *  the second, which the reading sees.
 *
 *  A different ability, never the same one on another target: two targets of
 *  one ability cost the same, and "changes something" is not "is good" (the
 *  +1 on the mover's own creature changes plenty). That narrowing is accepted
 *  for siblings too, and priced here: a higher-cost sibling whose change hurts
 *  the mover would still dominate. Fail-closed everywhere else: an outcome the
 *  probe cannot settle on every branch proves neither half. */
export function tickOnlyLoyaltyMovesDominated(
    state: GameState,
    pid: string,
    moves: readonly Move[]
): Set<Move> {
    const dominated = new Set<Move>();
    if (probing || state.gameOver || probeWindowOpen(state)) return dominated;
    if (!state.players.some((p) => p.id === pid)) return dominated;
    type Loyalty = { move: Move & { kind: "activate-ability" }; cost: number };
    const bySource = new Map<string, Loyalty[]>();
    for (let i = 0; i < moves.length; i++) {
        const move = moves[i];
        if (move.kind !== "activate-ability") continue;
        const source = findPermanent(state, move.cardInstanceId);
        const cost = source && abilityOf(source, move.abilityId)?.cost.loyalty;
        if (cost === undefined) continue;
        const group = bySource.get(move.cardInstanceId) ?? [];
        group.push({ move, cost });
        bySource.set(move.cardInstanceId, group);
    }
    bySource.forEach((group) => {
        if (group.length < 2) return;
        const outcomes = new Map<Move, LoyaltyOutcome>();
        const outcomeOf = (move: Move): LoyaltyOutcome => {
            let known = outcomes.get(move);
            if (known === undefined) {
                known = loyaltyActivationOutcome(state, pid, move);
                outcomes.set(move, known);
            }
            return known;
        };
        for (let i = 0; i < group.length; i++) {
            const tick = group[i];
            if (tick.cost < 0) continue;
            const siblings = group.filter(
                (s) =>
                    s.move.abilityId !== tick.move.abilityId &&
                    s.cost >= tick.cost
            );
            if (siblings.length === 0) continue;
            if (outcomeOf(tick.move) !== "tick-only") continue;
            if (siblings.some((s) => outcomeOf(s.move) === "changes")) {
                dominated.add(tick.move);
            }
        }
    });
    return dominated;
}

/** What a loyalty activation's resolution does to the observable position, on
 *  every branch: nothing (`"tick-only"`), something (`"changes"`), or a mix
 *  or a branch the probe cannot settle (`"unknown"`). */
type LoyaltyOutcome = "tick-only" | "changes" | "unknown";

function loyaltyActivationOutcome(
    state: GameState,
    pid: string,
    move: Move
): LoyaltyOutcome {
    if (move.kind !== "activate-ability") return "unknown";
    if (!probeEligible(state, pid, move, true)) return "unknown";
    probing = true;
    stats.probes++;
    try {
        const probe = cloneGameState(state);
        const spent = spentCostOf(state, pid, move);
        if (!applyProbeActivation(probe, pid, move)) return "unknown";
        branchWorkLeft = MAX_CHOICE_BRANCH_WORK;
        let sawSame = false;
        let sawChange = false;
        const settled = branchesAll(probe, state, pid, 0, (leaf) => {
            if (isNoOpDelta(state, leaf, pid, spent, "observable")) {
                sawSame = true;
            } else {
                sawChange = true;
            }
            return true;
        });
        if (!settled) return "unknown";
        if (sawSame && !sawChange) return "tick-only";
        if (sawChange && !sawSame) return "changes";
        return "unknown";
    } catch {
        return "unknown";
    } finally {
        probing = false;
    }
}

/** A continuation is live: nothing is probed in these windows. */
function probeWindowOpen(state: GameState): boolean {
    return Boolean(
        state.pendingCast ||
        state.pendingTarget ||
        state.pendingActivation ||
        state.pendingCompanionPay ||
        (state.pendingChoices?.length ?? 0) > 0
    );
}

/** The `branchesAll` walk with the other quantifier: every leaf must leave
 *  everything but the mover untouched, and `seen.sawNoOpBranch` records whether
 *  any leaf was a full no-op. Returns false — never "unknown" — for a leaf it
 *  cannot settle, so an unprovable branch suppresses nothing. */
function branchesTouchOnlyMover(
    probe: GameState,
    baseline: GameState,
    moverId: string,
    spent: SpentCost,
    depth: number,
    seen: { sawNoOpBranch: boolean }
): boolean {
    let steps = 0;
    while (probe.stack.length > baseline.stack.length) {
        if (steps++ >= MAX_SETTLE_STEPS) return false;
        if (
            probe.pendingCast ||
            probe.pendingTarget ||
            probe.pendingActivation ||
            probe.pendingCompanionPay
        ) {
            return false;
        }
        if ((probe.pendingChoices?.length ?? 0) > 0) break;
        if (probe.gameOver) return false;
        resolveTopOfStack(probe);
        checkStateBasedActions(probe);
    }

    const head = probe.pendingChoices?.[0];
    if (head) {
        if (depth >= MAX_CHOICE_DEPTH) return false;
        if (head.playerId !== moverId) return false;
        const candidates = choiceCandidates(probe, head, MAX_CHOICE_BRANCHES);
        if (candidates.length === 0) return false;
        for (let i = 0; i < candidates.length; i++) {
            const candidate = candidates[i];
            if (branchWorkLeft-- <= 0) return false;
            stats.choiceBranches++;
            const branch = cloneGameState(probe);
            if (!applyProbeChoice(branch, moverId, candidate.move)) {
                return false;
            }
            if (
                !branchesTouchOnlyMover(
                    branch,
                    baseline,
                    moverId,
                    spent,
                    depth + 1,
                    seen
                )
            ) {
                return false;
            }
        }
        return true;
    }

    // The leaf must be genuinely SETTLED — the same requirement `branchesAll`
    // makes. A half-resolved state (the settle loop's own step guard, a
    // suspension this probe cannot answer) would otherwise be compared as if it
    // were the outcome.
    if (probe.gameOver) return false;
    if (
        probe.pendingCast ||
        probe.pendingTarget ||
        probe.pendingActivation ||
        probe.pendingCompanionPay
    ) {
        return false;
    }
    if ((probe.pendingChoices?.length ?? 0) > 0) return false;
    if (probe.stack.length !== baseline.stack.length) return false;
    if (isNoOpDelta(baseline, probe, moverId, spent)) {
        seen.sawNoOpBranch = true;
        return true;
    }
    return touchesOnlyMoverDelta(baseline, probe, moverId, spent);
}

/** State-level bookkeeping a resolution ECHOES rather than causes (issue
 *  #3293), dropped from the comparison below.
 *
 *  Every writer of these three today sits one line from the PRIMARY change it
 *  records — a zone move, a departure, a life total — and on the opponent's
 *  side each of those is still compared in full, so dropping the echo cannot
 *  hide a resolution that reached them. What it stops is the mover's own
 *  bookkeeping masquerading as reach. That is a claim about the writers as they
 *  stand, not an invariant anything enforces: a SECOND writer added tomorrow
 *  would void it silently, unlike a new key, which reads as reach and so fails
 *  closed. Each entry below names the writer it was measured against, and each
 *  has a witness in `ai/__tests__/cheat-into-play-payoff.bot.test.ts` — remove
 *  it from this list and a named half of that pair goes red. */
const ECHOED_BOOKKEEPING_KEYS = [
    // Bumped by ANY creature dying, the mover's own included. Sole writer:
    // `removePermanentTo` (`state.ts`), immediately after the battlefield →
    // graveyard move — and for the opponent both zones are compared.
    "deathsThisTurn",
    // Bumped by ANY permanent reaching a graveyard, same sole writer and same
    // reasoning.
    "permanentsToGraveyardThisTurn",
    // Last-known information stamped for a permanent as it LEAVES the
    // battlefield. Same sole writer, on the departure itself, which is the
    // primary change.
    "lastKnownCopiable",
    // A life-gain tally, written one line after the life total it echoes, and
    // only for a gain that actually happened (a replaced or non-positive gain
    // returns before both). The life total is compared on the opponent's own
    // record.
    "lifeGainedThisTurn",
] as const;

/** True when `probe` differs from `baseline` in NOTHING outside the mover's own
 *  player record.
 *
 *  It runs through the module's own `normalize` rather than a hand-rolled
 *  digest, and that is not a style preference — the layer pass stamps its memo
 *  fields (`baseTypes`, `baseSubtypes`, …) onto every permanent LAZILY, the
 *  probe runs the engine and the baseline did not, so a raw compare reports a
 *  difference on every card the opponent controls and answers "this reaches
 *  them" for a spell that cannot touch them at all. `IGNORED_INSTANCE_KEYS`
 *  is where that trap is already solved; the first cut of this predicate
 *  (`search.ts`, issue #3194) re-introduced it and was measured inert the
 *  moment the opponent controlled any permanent.
 *
 *  The mover's own record is dropped from BOTH sides, so everything else — the
 *  opponent's whole record, and every state-level ledger, including ones added
 *  tomorrow — is compared by default, MINUS `ECHOED_BOOKKEEPING_KEYS`. Those
 *  three were the same trap one level up (issue #3293): a resolution that puts
 *  the mover's own creature onto the battlefield and then sacrifices it bumps
 *  `deathsThisTurn` and stamps `lastKnownCopiable`, neither of which is a fact
 *  about the opponent, and reading them as reach made this predicate — and with
 *  it every caller that holds or demotes a self-confined announcement — INERT
 *  for the whole cheat-into-play shape. Measured: `pass` was refused for Flash
 *  cheating in a vanilla body it could not pay for, on 5/5 seeds at 400
 *  iterations, and the same 5/5 answer the other way once the echoes stopped
 *  counting. */
function touchesOnlyMoverDelta(
    baseline: GameState,
    probe: GameState,
    moverId: string,
    spent: SpentCost
): boolean {
    const a = normalize(cloneGameState(baseline), moverId, spent, "base");
    const b = normalize(cloneGameState(probe), moverId, spent, "probe");
    if (!a || !b) return false;
    const bagList = [a, b] as unknown as Record<string, unknown>[];
    for (let i = 0; i < bagList.length; i++) {
        const bag = bagList[i];
        for (let j = 0; j < ECHOED_BOOKKEEPING_KEYS.length; j++) {
            const key = ECHOED_BOOKKEEPING_KEYS[j];
            delete bag[key];
        }
    }
    a.players = a.players.filter((p) => p.id !== moverId);
    b.players = b.players.filter((p) => p.id !== moverId);
    return deepEqual(a, b);
}

/** The choice-level counterpart of {@link isDominatedNoOpMove} (issue #1888
 *  item 3): is `move` — one candidate answer to the LIVE head choice `choice` —
 *  provably a no-op? Same probe, one level down.
 *
 *  `isDominatedNoOpMove` asks "would casting this change anything?"; by the time
 *  a mid-resolution choice is live the cast is already paid for and the only
 *  question left is whether THIS answer does anything. So the comparison drops
 *  the cost bookkeeping (there is no cost to forgive — an answer that taps a
 *  permanent has DONE something) and drops the two terms that necessarily move
 *  when a choice is answered: the `stack` (the item that raised the choice
 *  resolves away) and `pendingChoices` (the choice is consumed). Both are
 *  length-checked first, so an answer that leaves a NEW choice or puts a new
 *  item on the stack is never called a no-op.
 *
 *  Conservative and pure, exactly like its cast-level sibling: any doubt — a
 *  throw, an unsupported move kind, an unsettled stack — returns `false`. */
export function isNoOpChoiceAnswer(
    state: GameState,
    choice: PendingChoice,
    move: Move
): boolean {
    if (probing) return false;
    if (state.gameOver) return false;
    if ((state.pendingChoices?.length ?? 0) === 0) return false;
    if (state.pendingCast || state.pendingTarget || state.pendingActivation) {
        return false;
    }

    // Once per DECISION, not once per iteration (PR #1914 review finding 1).
    // The guards above are transient / per-world and are re-run every call; the
    // PROBE below is what costs, so only it is memoized. A memo MISS is what
    // increments `stats.probes`, which is precisely what lets the O(root
    // decisions) guard in `dominance.bot.test.ts` see a regression here.
    const memo = choiceProbeMemo;
    const key = memo ? choiceAnswerIdentity(state, choice, move) : undefined;
    if (memo && key !== undefined) {
        const cached = memo.get(key);
        if (cached !== undefined) return cached;
    }
    const verdict = probeNoOpChoiceAnswer(state, choice, move);
    if (memo && key !== undefined) memo.set(key, verdict);
    return verdict;
}

// ---------------------------------------------------------------------------
// Per-decision memo for the choice probe (PR #1914 review finding 1)
// ---------------------------------------------------------------------------
//
// `isNoOpChoiceAnswer` is reached from `dslChoicePrior` (`choicePriors.ts`),
// which `choiceCandidates` calls for EVERY candidate at EVERY choice-node visit
// — tree descent and rollout alike. Unmemoized that is O(iterations): measured
// 42 probes at 40 iterations vs 401 at 400 on a live `choose-hand-card` node,
// the exact #1905 review-finding-3 shape this module's header forbids ("In-tree
// enumeration does NOT probe … 42.6% of a 300-iteration search's wall clock").
//
// The fix is the same shape as `searchWithTrace`'s `deniedRootKeys` deny-set:
// prove it ONCE per decision and reuse the verdict for the whole search. The
// memo lives for exactly one `searchWithTrace` call (`beginDominanceDecision` /
// `endDominanceDecision`, called in a `finally`), so a verdict never outlives
// the position it was proved against.
//
// The key is the choice's IDENTITY, deliberately NOT the world state: every
// iteration re-determinizes, so a state-keyed memo would never hit. Identity is
// (source card definition, resolution step, choice id, kind, chooser, answer) —
// all stable across determinizations of the same logical choice node, and
// stable too when the SAME node is reached by casting the source inside the
// tree (where the stack item id is freshly minted each iteration and therefore
// useless as a key).
//
// The accepted narrowing, and why it is cheap: two determinized worlds could in
// principle disagree about whether the same answer is a no-op, and the memo
// reports the first world's verdict for both. That is the identical tradeoff
// the root deny-set already makes (a root verdict reused for every iteration) —
// and the stake here is strictly lower: this feeds a PRIOR, an ordering bias
// that decays with visits and never changes legality, not a pruning decision.
// Outside a decision scope (`choiceProbeMemo === null` — a direct unit-test
// call, the client-side Brain) nothing is cached and every call probes.

let choiceProbeMemo: Map<string, boolean> | null = null;

/** Open a decision scope: `isNoOpChoiceAnswer` proves each distinct choice
 *  answer at most once until {@link endDominanceDecision}. Called by
 *  `searchWithTrace`; re-entrant calls simply reopen an empty scope. */
export function beginDominanceDecision(): void {
    choiceProbeMemo = new Map();
    tapDominanceMemo = new Map();
}

/** Close the decision scope opened by {@link beginDominanceDecision} and drop
 *  every cached verdict. MUST run in a `finally` — a leaked scope would carry
 *  verdicts into the next, unrelated position. */
export function endDominanceDecision(): void {
    choiceProbeMemo = null;
    tapDominanceMemo = null;
}

/** The memo key: what makes two choice answers "the same decision" across
 *  determinized worlds. Returns `undefined` when no stable identity can be
 *  built, which disables caching for that call rather than risking a collision.
 *
 *  The stack item's CARD DEFINITION id is used, never its instance id: the
 *  instance id is minted afresh every time the source is cast inside the tree,
 *  so keying on it would be a guaranteed miss (and put probes back on
 *  O(iterations)). Definition + step + `choiceId` is exactly the tuple the
 *  engine itself uses to key `StackItem.collectedChoices`. */
function choiceAnswerIdentity(
    state: GameState,
    choice: PendingChoice,
    move: Move
): string | undefined {
    // Only the `resolution-choice` shape has a world-STABLE answer identity (a
    // set of card instance ids, empty for the degenerate branch this is asked
    // about). Any other move kind names world-local ids with no stable
    // counterpart, so it is left uncached rather than keyed unsoundly.
    if (move.kind !== "resolution-choice") return undefined;
    const item = choiceStackItem(state, choice.stackItemId);
    const defId = (item?.card as { id?: string } | undefined)?.id;
    if (!defId) return undefined;
    const ids = move.cardInstanceIds ?? [];
    return [
        defId,
        choice.kind,
        choice.step,
        choice.choiceId,
        choice.playerId,
        ids.length === 0 ? "<none>" : ids.slice().sort().join(","),
    ].join("|");
}

/** The probe itself — everything {@link isNoOpChoiceAnswer} memoizes. */
function probeNoOpChoiceAnswer(
    state: GameState,
    choice: PendingChoice,
    move: Move
): boolean {
    probing = true;
    stats.probes++;
    try {
        const probe = settleProbedChoiceAnswer(state, choice, move);
        return probe !== null && isNoOpChoiceDelta(state, probe);
    } catch {
        return false;
    } finally {
        probing = false;
    }
}

/** `move` answered on a clone and the resolution that raised `choice` run to
 *  completion — or `null` when it does not settle cleanly (a further choice,
 *  a pending cast / target / activation, a game end, a new stack item, the
 *  step cap). Callers own the `probing` latch, the stats and the catch. */
function settleProbedChoiceAnswer(
    state: GameState,
    choice: PendingChoice,
    move: Move
): GameState | null {
    const probe = cloneGameState(state);
    if (!applyProbeChoice(probe, choice.playerId, move)) return null;
    let steps = 0;
    while (probe.stack.length >= state.stack.length) {
        if (steps++ >= MAX_SETTLE_STEPS) return null;
        if ((probe.pendingChoices?.length ?? 0) > 0) return null;
        if (
            probe.pendingCast ||
            probe.pendingTarget ||
            probe.pendingActivation ||
            probe.gameOver
        ) {
            return null;
        }
        resolveTopOfStack(probe);
        checkStateBasedActions(probe);
    }
    if ((probe.pendingChoices?.length ?? 0) > 0) return null;
    if (probe.stack.length !== state.stack.length - 1) return null;
    return probe;
}

/** Exact-equality test for a settled choice answer: everything except the two
 *  terms answering a choice necessarily moves (`stack`, `pendingChoices`,
 *  already length-checked by the caller) plus the module's standard bookkeeping
 *  ignore lists. Fail-closed by the same construction as `isNoOpDelta`. */
function isNoOpChoiceDelta(baseline: GameState, probe: GameState): boolean {
    const a = normalize(cloneGameState(baseline), "", {}, "base");
    const b = normalize(cloneGameState(probe), "", {}, "probe");
    if (!a || !b) return false;
    const sideList = [a, b] as unknown as Record<string, unknown>[];
    for (let i = 0; i < sideList.length; i++) {
        const side = sideList[i];
        delete side.stack;
        delete side.pendingChoices;
    }
    return deepEqual(a, b);
}

// ---------------------------------------------------------------------------
// Tap-status dominance between choice answers (issue #6935)
// ---------------------------------------------------------------------------
//
// "Untap up to two lands" (Cloud of Faeries, Frantic Search, Time Spiral's
// all-controllers pool) answered with nothing, or with the OPPONENT's lands.
// The rollout scores at the bot's next precombat main phase — AFTER its untap
// step (CR 502.3) — so every answer's leaf has the same lands untapped and
// the whole difference is washed out: the answers tie inside `outcomeEps`, a
// signed prior does not move the visit split enough to matter (measured), and
// the material tie-break picks by rollout noise.
//
// The answers are not a judgement call, though: they are ordered by PROOF.
// Settled on clones, two answers whose positions are identical except for
// the tapped/untapped status of some permanents (CR 110.5) are comparable
// permanent by permanent — the chooser's own permanent untapped is at least
// as good for them as tapped (untapped can still be left unused; a tapped
// one cannot be tapped for a cost, CR 701.26a), an opponent's permanent
// tapped is at least as good as untapped. An answer no better on any
// permanent and worse on one is DOMINATED and dropped from the node.
//
// Sign-agnostic generators stay sign-agnostic: nothing here reads WHAT the
// resolution does. A trade-off answer (a per-pick payment, a counter, damage)
// differs from its siblings in more than tap status, is never comparable, and
// is never pruned; and an answer that does not settle cleanly prunes nothing.
//
// Fail-closed narrowing, CR 110.5a ("status … may affect a permanent's
// characteristics"). A permanent whose tap status flips is admitted only
// when it is a LAND and NOTHING else in the settled state names its id — a
// "for as long as this remains tapped" duration, an attachment, an effect
// source, a lower stack item targeting it all would. Lands only, because the
// ordering assumes a tapped permanent is either re-tappable at will (a land's
// mana ability) or read by nothing: Howling Mine ("if this artifact is
// untapped") is a permanent where the chooser's own TAPPED copy can be
// strictly better, and its definition-borne condition is invisible to a state
// diff. A tapped-matters static on a land read from the definition alone is
// the accepted gap (storage lands are safe: their `{T}` cost re-taps).
//
// Memoized per decision like `isNoOpChoiceAnswer`, keyed on the choice
// identity plus the pool's own tap vector — the state that actually decides
// the verdict — so an in-tree node reached on a different line with different
// lands tapped is proved again rather than read from the wrong world.

/** Per decision: the DOMINATED answer keys per node identity. Dominated,
 *  never survivors — a candidate a later world adds that the cached verdict
 *  never probed is kept, not dropped (PR review finding 1). */
let tapDominanceMemo: Map<string, ReadonlySet<string>> | null = null;

type SettledAnswer = {
    /** `isTapped` per battlefield permanent, by instance id. */
    tapped: Map<string, boolean>;
    /** Controller per battlefield permanent, by instance id. */
    controller: Map<string, string>;
    /** The battlefield permanents that are lands. */
    land: Set<string>;
    /** The normalized settled state with every `isTapped` stripped. The
     *  stack is kept: after the settle it is the same lower items on every
     *  answer, and a reference from one of them must reach the id gate. */
    rest: GameState;
    /** `rest`, serialized once for the id-reference gate. */
    restJson: string;
};

function settledAnswerReading(
    state: GameState,
    choice: PendingChoice,
    move: Move
): SettledAnswer | null {
    const probe = settleProbedChoiceAnswer(state, choice, move);
    if (!probe) return null;
    const rest = normalize(probe, "", {}, "probe");
    if (!rest) return null;
    delete (rest as { pendingChoices?: unknown }).pendingChoices;
    const tapped = new Map<string, boolean>();
    const controller = new Map<string, string>();
    const land = new Set<string>();
    const playerList = rest.players;
    for (let i = 0; i < playerList.length; i++) {
        const player = playerList[i];
        const cardList = player.battlefield;
        for (let j = 0; j < cardList.length; j++) {
            const card = cardList[j];
            tapped.set(card.id, card.isTapped === true);
            controller.set(card.id, card.controllerId);
            if (isLand(card)) land.add(card.id);
            delete (card as { isTapped?: boolean }).isTapped;
        }
    }
    return {
        tapped,
        controller,
        land,
        rest,
        restJson: JSON.stringify(rest),
    };
}

/** -1: `a` is dominated by `b`; 1: `b` by `a`; "equal": the same settled
 *  position; 0: incomparable. */
function compareTapStatus(
    a: SettledAnswer,
    b: SettledAnswer,
    chooserId: string
): -1 | 0 | 1 | "equal" {
    if (a.restJson !== b.restJson && !deepEqual(a.rest, b.rest)) return 0;
    let aBetter = false;
    let bBetter = false;
    // oxlint-disable-next-line tolaria/no-for-of -- a Map/Set with an early exit, which forEach cannot take (issue #10126)
    for (const [id, aTapped] of a.tapped) {
        const bTapped = b.tapped.get(id);
        if (bTapped === undefined) return 0;
        if (aTapped === bTapped) continue;
        if (!a.land.has(id)) return 0;
        // The id-reference gate: one occurrence is the card's own `id`.
        if (a.restJson.split(`"${id}"`).length - 1 !== 1) return 0;
        const mine = a.controller.get(id) === chooserId;
        // Better for the chooser: own permanent untapped, other side tapped.
        if (mine !== aTapped) aBetter = true;
        else bBetter = true;
    }
    if (aBetter && !bBetter) return 1;
    if (bBetter && !aBetter) return -1;
    return aBetter ? 0 : "equal";
}

/** Drop the answers to the live head `choice` that are tap-status DOMINATED
 *  by a sibling (see the section header). Only `choose-permanents` answers
 *  are compared; any other kind, fewer than two candidates, or any doubt
 *  returns `candidates` unchanged. Of two answers that settle to the SAME
 *  position, one is kept. Never empties the set: domination is a strict
 *  partial order and equality is dedupe, so a maximal answer always survives. */
export function pruneTapDominatedAnswers<T extends { key: string; move: Move }>(
    state: GameState,
    choice: PendingChoice,
    candidates: T[]
): T[] {
    if (choice.kind !== "choose-permanents") return candidates;
    if (candidates.length < 2 || probing || state.gameOver) return candidates;
    if (candidates.some((c) => c.move.kind !== "resolution-choice")) {
        return candidates;
    }
    if (state.pendingCast || state.pendingTarget || state.pendingActivation) {
        return candidates;
    }
    const memo = tapDominanceMemo;
    const key = memo
        ? tapDominanceIdentity(state, choice, candidates)
        : undefined;
    const cached = key !== undefined ? memo?.get(key) : undefined;
    const dominated = cached ?? probeTapDominance(state, choice, candidates);
    if (memo && key !== undefined && cached === undefined) {
        memo.set(key, dominated);
    }
    const kept = candidates.filter((c) => !dominated.has(c.key));
    return kept.length > 0 ? kept : candidates;
}

/** The dominated candidate keys — everything {@link pruneTapDominatedAnswers}
 *  memoizes. */
function probeTapDominance<T extends { key: string; move: Move }>(
    state: GameState,
    choice: PendingChoice,
    candidates: T[]
): ReadonlySet<string> {
    probing = true;
    try {
        const readings = candidates.map((c) => {
            stats.probes++;
            try {
                return settledAnswerReading(state, choice, c.move);
            } catch {
                return null;
            }
        });
        const dominated = new Set<number>();
        for (let i = 0; i < readings.length; i++) {
            const a = readings[i];
            if (!a) continue;
            for (let j = i + 1; j < readings.length; j++) {
                const b = readings[j];
                if (!b) continue;
                const verdict = compareTapStatus(a, b, choice.playerId);
                if (verdict === -1) dominated.add(i);
                if (verdict === 1) dominated.add(j);
                // One position, two spellings — "untap my Island" and "untap
                // my Island and their untapped Mountain". Keep the answer
                // naming fewer permanents (the earlier one on a tie), so the
                // bot never submits a pick that only names the other side.
                if (verdict === "equal") {
                    dominated.add(
                        pickCount(candidates[j].move) <
                            pickCount(candidates[i].move)
                            ? i
                            : j
                    );
                }
            }
        }
        return new Set(
            candidates.filter((_, i) => dominated.has(i)).map((c) => c.key)
        );
    } finally {
        probing = false;
    }
}

function pickCount(move: Move): number {
    return move.kind === "resolution-choice"
        ? (move.cardInstanceIds?.length ?? 0)
        : 0;
}

/** Memo key: the choice's identity (as `choiceAnswerIdentity`, minus the
 *  answer), the tap status of every permanent on the battlefield — the pool
 *  and the rest of the board alike, since either can flip — and the candidate
 *  keys themselves, so a world whose generator emitted a different set (an
 *  animated land's P/T in its pick identity, a different filter result) is
 *  proved again rather than read against a dominator it does not have (PR
 *  review finding 1). `undefined` disables caching for the call. */
function tapDominanceIdentity(
    state: GameState,
    choice: PendingChoice,
    candidates: readonly { key: string }[]
): string | undefined {
    const item = choiceStackItem(state, choice.stackItemId);
    const defId = (item?.card as { id?: string } | undefined)?.id;
    if (!defId) return undefined;
    const board = state.players
        .flatMap((p) => p.battlefield)
        .map((c) => `${c.id}${c.isTapped ? "t" : "u"}`)
        .sort()
        .join(",");
    return [
        defId,
        choice.step,
        choice.choiceId,
        choice.playerId,
        board,
        candidates.map((c) => c.key).join(" || "),
    ].join("|");
}

// ---------------------------------------------------------------------------
// Probe application — leaf engine calls only (no `search.ts` / `applyMove.ts`,
// so this module stays off `moves.ts`' runtime import graph)
// ---------------------------------------------------------------------------

/** Put the cast spell on the probe's stack exactly as the real cast does
 *  (CR 601.2i): card leaves hand, stack item carries targets / X / mode, the
 *  SPELL_CAST event fires and its triggers are flushed onto the stack above the
 *  spell. Returns false when the move can't be realised.
 *
 *  Exported for the producer-census guard (issue #2473): `isDominatedNoOpMove`
 *  returns only a boolean and no shipped card reads `castOffSorceryTiming` yet,
 *  so this builder's timing stamp has no reachable observation through the
 *  public seam. */
export function applyProbeCast(
    probe: GameState,
    pid: string,
    move: Extract<Move, { kind: "cast-spell" }>
): boolean {
    const player = probe.players.find((p) => p.id === pid);
    if (!player) return false;
    const handCard = player.hand.find((c) => c.id === move.cardInstanceId);
    if (!handCard) return false;
    // CR 601.2h / 702.44a — a `noteManaSpent` card records the colours it was
    // paid with, exactly as the tree's cast commit stamps it (`applyMove.ts`):
    // a probe without the record reads 0 colours, so a Converge cast looked
    // like a no-op and `isDominatedNoOpMove` deleted it from the legal moves.
    // Read BEFORE the taps, which may sacrifice a source.
    const castDef = tryGetDefinition(
        (handCard.card as { id?: string }).id ?? ""
    );
    const notedManaSpent =
        castDef && recordsManaSpentToCast(castDef)
            ? searchCastManaSpent(
                  probe,
                  pid,
                  move.tapPlan,
                  move.alternativeCostId === undefined
                      ? { manaCost: castDef.manaCost, chosenX: move.chosenX }
                      : undefined
              )
            : undefined;
    const manaSpentByColor = searchCastManaSpentByColor(
        probe,
        pid,
        move.tapPlan
    );
    const restrictedXManaOwedStamp = searchRestrictedXManaOwedStamp(
        probe,
        pid,
        handCard,
        castDef,
        move.chosenX
    );
    applyTapPlanInSearch(probe, pid, move.tapPlan, "keep");
    const spellCard = removeFromZone(
        probe,
        player,
        move.cardInstanceId,
        "hand",
        pid
    );
    const stackItem: StackItem = {
        ...spellCard,
        zone: "stack",
        castById: pid,
        ...(move.targets.length > 0 ? { targets: move.targets } : {}),
        ...(move.chosenX !== undefined ? { chosenX: move.chosenX } : {}),
        ...(notedManaSpent ? { notedManaSpent } : {}),
        ...restrictedXManaOwedStamp,
        ...announcedModeFields(move),
        // CR 601.2a — Cast Provenance: the probe only casts from hand, and
        // stamps it as every real cast commit does.
        castFromZone: "hand",
        // CR 307.1 / 117.1a / 601.3a (issue #2473) — the third
        // build-a-spell-StackItem-and-push site. This probe produces no
        // persisted state, but its whole contract (see the doc comment above)
        // is "exactly as the real cast does": a probe board that diverges from
        // the tree's on a flag a card can read is precisely the shape
        // `isNoOpDelta` would then misjudge. Evaluated pre-push on `probe`.
        ...(wasCastOffSorceryTiming(probe, pid)
            ? { castOffSorceryTiming: true }
            : {}),
    };
    // CR 601.2b (issue #3215) — the cast-MODE census, the same one both search
    // executors apply (`gre/castMode.ts`). This is the FIFTH
    // build-a-StackItem-from-a-cast site and the census did not reach it, which
    // is worse here than the drift issue #2796 documented: a mode the probe
    // drops does not merely mis-value the line, it DELETES it. The probe's
    // verdict is "applying this changes nothing", and an unstamped overload
    // cast resolves against an EMPTY `forEach { set: "targets" }` member set —
    // provably a no-op, so `isDominatedNoOpMove` pruned the overloaded cast out
    // of the bot's legal moves entirely and the bot could only pass. Bestow and
    // morph had the same latent hole (a bestowed probe resolving as a creature
    // spell, a morph probe as its face-up self); stamping from the shared
    // census closes all of them at once and keeps a new mode from reopening it.
    applyCastModeCharacteristics(probe, stackItem, move.alternativeCostId);
    probe.stack.push(stackItem);
    emitSpellCastEvent(probe, stackItem, undefined, manaSpentByColor);
    processPendingActionTriggers(probe);
    checkStateBasedActions(probe);
    return true;
}

/** Put the activated ability on the probe's stack (CR 602.2). Costs are paid
 *  coarsely (tap plan + the {T} on the source) EXCEPT the self-sacrifice leg,
 *  which is paid exactly (CR 118.1 / 601.2h / 701.21, issue #3424);
 *  `isProbeEligibleMove` already refused every other cost shape whose payment
 *  could itself be the payoff. */
function applyProbeActivation(
    probe: GameState,
    pid: string,
    move: Extract<Move, { kind: "activate-ability" }>
): boolean {
    const located = findPermanent(probe, move.cardInstanceId);
    if (!located) return false;
    const ability = abilityOf(located, move.abilityId);
    if (!ability) return false;
    applyTapPlanInSearch(probe, pid, move.tapPlan, "keep");
    if (ability.cost.tap) located.isTapped = true;
    // CR 601.2h / 701.21 (issue #3424) — pay the self-sacrifice leg through the
    // engine's own choke point, so the departure fires every event, queues every
    // leave-the-battlefield / death trigger and rewrites the card object exactly
    // as the real payment does. A payoff that lives in the PAYMENT rather than
    // in the resolution — a death trigger, a sacrifice made in response to a
    // gain-control effect — therefore settles inside the probe as a real delta
    // and BLOCKS the prune on its own. That is what lets the eligibility gate
    // state its refusal over the payoff instead of over the cost shape.
    //
    // BEFORE the stack item is built, because both real paths do
    // (`gre/activation.ts` and the targeted-activation branch of `game.ts` both
    // pay, then clone the departed card): `removePermanentTo` deletes
    // `counters`, writes `countersAtLeave` and reverts a copy / face-down /
    // transformed body, so an item cloned earlier would resolve against a
    // RICHER object than the real one (Icatian Moneychanger reads its own
    // credit counters at resolve, CR 608.2g).
    //
    // CR 118.1 + CR 608.2h — the source's last-known characteristics are taken
    // first, exactly as the real payment stamps them
    // (`sacrificeSourceSnapshot`): a probe that resolved "It deals damage equal
    // to its power" with no snapshot would skip the damage, see no delta but the
    // cost, and prune a line that wins the game (issue #4317).
    const selfSacrificeSnapshot = ability.cost.sacrifice
        ? sacrificeSourceSnapshot(probe, located)
        : undefined;
    if (ability.cost.sacrifice) {
        removePermanentTo(probe, move.cardInstanceId, "graveyard", "sacrifice");
    }
    // The stack item is a virtual COPY of the source. Take it from a second
    // clone so no nested array is shared with the card the probe still holds —
    // on the battlefield for an unsacrificed source, in the graveyard for a
    // sacrificed one.
    const copySource = findCardInAnyZone(
        cloneGameState(probe),
        move.cardInstanceId
    );
    if (!copySource) return false;
    const stackItem: StackItem = {
        ...copySource,
        zone: "stack",
        castById: pid,
        abilityId: move.abilityId,
        ...(move.targets.length > 0 ? { targets: move.targets } : {}),
        ...(move.chosenX !== undefined ? { chosenX: move.chosenX } : {}),
        ...(selfSacrificeSnapshot
            ? { additionalSacrificeSnapshot: selfSacrificeSnapshot }
            : {}),
    };
    probe.stack.push(stackItem);
    // CR 603.3b — the payment's triggers are put on the stack the next time a
    // player would receive priority, which is AFTER the ability is on it, so
    // they sit above the ability and resolve first. Flushing here rather than
    // before the push is what gets that order right.
    if (ability.cost.sacrifice) processPendingActionTriggers(probe);
    checkStateBasedActions(probe);
    return true;
}

function abilityOf(card: CardInstanceState, abilityId: string) {
    const def = tryGetDefinition((card.card as { id?: string }).id ?? "");
    return def?.activatedAbilities?.find((a) => a.id === abilityId);
}

// ---------------------------------------------------------------------------
// Settle + all-branches recursion
// ---------------------------------------------------------------------------

/** Resolve `probe` down to `baseline`'s stack depth, with the LEAF question
 *  left to the caller. When resolution suspends on a mid-resolution CHOICE
 *  owned by the mover, EVERY candidate branch must satisfy it
 *  (mode/choice-dependent futility, Vision Charm): one useful branch is enough
 *  to keep the move. Every settled leaf must satisfy `leaf`, and every leaf that cannot be
 *  settled (the step cap, a live continuation, a choice the mover does not own,
 *  the depth cap, the work budget, a game over) answers `false`. So whatever
 *  `leaf` asks, an unprovable branch never proves it. */
function branchesAll(
    probe: GameState,
    baseline: GameState,
    moverId: string,
    depth: number,
    leaf: (settled: GameState) => boolean
): boolean {
    let steps = 0;
    while (probe.stack.length > baseline.stack.length) {
        if (steps++ >= MAX_SETTLE_STEPS) return false;
        if (
            probe.pendingCast ||
            probe.pendingTarget ||
            probe.pendingActivation ||
            probe.pendingCompanionPay
        ) {
            return false;
        }
        if ((probe.pendingChoices?.length ?? 0) > 0) break;
        if (probe.gameOver) return false;
        resolveTopOfStack(probe);
        checkStateBasedActions(probe);
    }

    const head = probe.pendingChoices?.[0];
    if (head) {
        if (depth >= MAX_CHOICE_DEPTH) return false;
        if (head.playerId !== moverId) return false;
        const candidates = choiceCandidates(probe, head, MAX_CHOICE_BRANCHES);
        if (candidates.length === 0) return false;
        for (let i = 0; i < candidates.length; i++) {
            const candidate = candidates[i];
            // The work budget, not the depth cap, is what keeps a deeper bound
            // affordable (issue #3194): a probe may open at most
            // `MAX_CHOICE_BRANCH_WORK` branches in total, however they are
            // distributed across the tree.
            if (branchWorkLeft-- <= 0) return false;
            stats.choiceBranches++;
            const branch = cloneGameState(probe);
            if (!applyProbeChoice(branch, moverId, candidate.move))
                return false;
            if (!branchesAll(branch, baseline, moverId, depth + 1, leaf)) {
                return false;
            }
        }
        return true;
    }

    if (probe.gameOver) return false;
    if (probe.stack.length !== baseline.stack.length) return false;
    return leaf(probe);
}

/** Answer a mid-resolution choice through the SAME pure resolvers the real
 *  mutations drive. Only the two kinds a spell/ability resolution can raise for
 *  its own controller are handled; anything else is unprovable. */
function applyProbeChoice(
    branch: GameState,
    moverId: string,
    move: Move
): boolean {
    if (move.kind === "resolution-choice") {
        applyPendingChoiceSubmit(branch, {
            playerId: moverId,
            stackItemId: move.stackItemId,
            step: move.step,
            choiceId: move.choiceId,
            cardInstanceIds: move.cardInstanceIds,
            // CR 701.22 / 701.25 / 701.44a (issue #2996) — the THIRD
            // `Move → submitResolutionChoice` site, and the one the widening
            // first missed (PR review finding 2). An `order-top` answer
            // partitions the looked-at window, and its "keep nothing" policy is
            // exactly the empty-`cardInstanceIds` shape this probe is built to
            // test; without the second list the resolver throws
            // ("order-top must place every looked-at card once") and
            // `probeNoOpChoiceAnswer`'s bare catch swallows it, so the probe
            // silently proves nothing about the one answer that moves every
            // card in the window.
            ...(move.secondZoneIds
                ? { secondZoneIds: move.secondZoneIds }
                : {}),
        });
        checkStateBasedActions(branch);
        return true;
    }
    if (move.kind === "may-pay") {
        // A `tapPlan` accept needs no replay: its taps are themselves a change
        // of state, so the empty pool's throw and a replay both read "not a
        // no-op".
        applyMayPaySubmit(branch, {
            playerId: moverId,
            accept: move.accept,
            ...(move.sacrificeIds ? { sacrificeIds: move.sacrificeIds } : {}),
            ...(move.discardIds ? { discardIds: move.discardIds } : {}),
            ...(move.graveyardIds ? { graveyardIds: move.graveyardIds } : {}),
        });
        checkStateBasedActions(branch);
        return true;
    }
    // Issue #4441 — no other answer is one this probe replays, so each is
    // unprovable; listed, so a new Move kind reds `check:ts`.
    switch (move.kind) {
        case "pass":
        case "mulligan":
        case "mulligan-bottom":
        case "land-entry":
        case "draw-replacement":
        case "replacement-order":
        case "miracle-reveal":
        case "madness-decline":
        case "rebound-decline":
        case "name-card":
        case "number-choice":
        case "random-reveal-ack":
        case "play-land":
        case "summon-companion":
        case "turn-face-up":
        case "plot":
        case "unlock-half":
        case "foretell":
        case "suspend":
        case "cast-spell":
        case "activate-ability":
        case "activate-granted-ability":
        case "activate-mana-ability":
        case "submit-target":
        case "declare-attackers":
        case "declare-blockers":
        case "repeat-loop":
        case "shortcut-response":
            return false;
        default:
            return assertNever(move, "Move kind in applyProbeChoice");
    }
}

// ---------------------------------------------------------------------------
// The exact-equality test
// ---------------------------------------------------------------------------

/** `GameState` keys that a cast/activation moves for BOOKKEEPING reasons alone:
 *  priority/pass wiring, RNG cursors, event queues, id allocators, and the storm
 *  tallies. Everything NOT listed here is compared — the fail-closed default. */
export const IGNORED_STATE_KEYS = [
    "priorityPlayerId",
    "passCount",
    "rngSeed",
    "rngCounter",
    "pendingEvents",
    "pendingTriggerBatch",
    "pendingReflexiveTriggers",
    "pendingReveals",
    "autoPassPlayers",
    "singleShotAutoPass",
    "queuedEndTurn",
    "passUntilAction",
    "queuedPassUntilAction",
    "expectedInput",
    "spellsCastThisTurn",
    "lastSpellCastThisTurn",
    "abilityResolutionCounts",
    "nextInstanceId",
    "nextTokenSeq",
    "nextWorldSeq",
    "nextGrantSeq",
    "nextRevealSeq",
    "nextDelayedSeq",
    "nextEmblemSeq",
    // Feedback Events (PRD #11621 § A): what an action looked like, never
    // what it did to the position.
    "feedbackEvents",
    "feedbackDraft",
    // The end-of-game life series (`gre/gameRecord.ts`): display-only, read
    // by no rule, grown at every turn boundary.
    "lifeSeries",
] as const;

/** Per-player keys stripped on EVERY player, not only the mover: display-only
 *  records no rule reads. `gameCounts` (`gre/gameRecord.ts`) moves with the
 *  damage, sacrifices and draws a move makes, so comparing it would keep a
 *  move whose board change the compare otherwise forgives (marked damage that
 *  cannot become lethal, a paid sacrifice). */
export const IGNORED_PLAYER_KEYS = ["gameCounts"] as const;

/** Per-card allocator/bookkeeping cursors, stripped on EVERY instance. */
export const IGNORED_INSTANCE_KEYS = [
    "worldSeq",
    "staticSeq",
    // CR 613.7d — the graveyard twin of `staticSeq`, minted lazily by the
    // engine, so the same presence argument applies.
    "zoneStaticSeq",
    // PRD #2064 S3 — the layer-6 base, captured LAZILY the first time
    // `syncLayer6` derives for a permanent. Exactly `staticSeq`'s shape one
    // line up: a bookkeeping cursor whose mere PRESENCE distinguishes a state
    // the engine has touched from one it has not, so the probe (which runs the
    // engine) would always differ from the untouched baseline and no move could
    // ever be proved dominated. Nothing is masked by ignoring it: it is derived
    // from `staticAbilities`, which this comparison still makes in full.
    "baseStaticAbilities",
    // PRD #2064 S4 — the layer-2-to-5 bases and the one-way "this engine has
    // derived this instance" marker, all captured LAZILY the first time
    // `syncLayers2to5` runs for a permanent. Identical argument to
    // `baseStaticAbilities` above: their mere PRESENCE distinguishes a state the
    // engine has touched from one it has not, so the probe — which runs the
    // engine — would differ from the untouched baseline on every card and no
    // move could ever be proved dominated. (`printedSubtypes` rides along for
    // the same reason: it is `baseSubtypes`' derived twin, written by the same
    // first derivation.) Nothing is masked: each is derived from
    // `controllerId` / `types` / `subtypes`, which this comparison still makes
    // in full.
    "baseControllerId",
    "baseTypes",
    "baseSubtypes",
    "activationsThisTurn",
    // CR 702.177a — spending an exhaust is only ever a price to its controller.
    "exhaustedAbilities",
    "triggersThisTurn",
    // CR 702.40a — the cast-time copy of `GameState.spellsCastThisTurn` a spell
    // on the stack carries for the card preview. Display only: nothing in the
    // engine reads it (storm reads the live global tally, which this comparison
    // and the repetition fingerprint still see where it matters), and it moves
    // on every cast exactly like the tallies in `IGNORED_MOVER_PLAYER_KEYS`.
    "spellsCastBefore",
] as const;

/** The mover's own cast bookkeeping. Deliberately NOT here: `manaPool` and
 *  `restrictedMana`. The probe pays mana costs by MARKING SOURCES TAPPED and
 *  never credits or debits the pool (`applyTapPlanInSearch` under
 *  `pool: "keep"` — the tree debits the plan's `poolDraw`, the probe does
 *  not), so on the probe side the pool moves for exactly one reason — the
 *  RESOLUTION produced mana. Ignoring
 *  it made every ritual (Dark Ritual, Cabal Ritual: `effects: [{ op: "addMana"
 *  }]`) "provably" a no-op and pruned the bot's whole ramp package. Comparing
 *  it is both cheaper and stricter than scanning a script for `addMana`: any
 *  future Op that touches the pool is caught by the fail-closed default. */
export const IGNORED_MOVER_PLAYER_KEYS = [
    "spellsCastThisTurn",
    // Lifetime sibling of spellsCastThisTurn (issue #790) — same "moves on
    // every cast" shape, so it belongs on the same ignore list for the same
    // reason: counting it would make every cast "provably" non-dominated.
    "spellsCastThisGame",
    // The per-type split of spellsCastThisTurn — moves on every cast with it.
    "spellTypesCastThisTurn",
    // …and its per-spell colour record.
    "spellColorsCastThisTurn",
    // …and its per-spell card/subtype record.
    "spellRecordsCastThisTurn",
    "qualifyingActionThisTurn",
    // The spent card itself reaches the mover's graveyard, so this tally moves
    // on every cast, and only an opponent of the mover ever reads it. The cards
    // that arrived are still compared, as the zone difference they are.
    "cardsPutIntoGraveyardThisTurn",
] as const;

/** `baseline` and the settled `probe` as the compare reads them: fresh copies,
 *  normalized (`normalize`), the mover's own taps forgiven. `null` when what
 *  was spent cannot be accounted for. */
function comparedPair(
    baseline: GameState,
    probe: GameState,
    moverId: string,
    spent: SpentCost,
    reading: "exact" | "observable"
): { base: GameState; settled: GameState } | null {
    const read = (state: GameState): GameState => {
        const copy = cloneGameState(state);
        if (reading === "observable") readObservableCharacteristics(copy);
        return copy;
    };
    const a = normalize(read(baseline), moverId, spent, "base");
    const b = normalize(read(probe), moverId, spent, "probe");
    if (!a || !b) return null;
    // Tapping is a COST, untapping is a DELTA: forgive only untapped → tapped
    // on the mover's own permanents, and only against the matching baseline
    // instance. An effect that UNTAPS still registers as a difference.
    const baseTapped = new Map<string, boolean>();
    const basePlayer = a.players.find((p) => p.id === moverId);
    const probePlayer = b.players.find((p) => p.id === moverId);
    if (!basePlayer || !probePlayer) return null;
    const baseList = basePlayer.battlefield;
    for (let i = 0; i < baseList.length; i++) {
        baseTapped.set(baseList[i].id, baseList[i].isTapped);
    }
    const cList = probePlayer.battlefield;
    for (let i = 0; i < cList.length; i++) {
        const c = cList[i];
        if (c.isTapped && baseTapped.get(c.id) === false) c.isTapped = false;
    }
    return { base: a, settled: b };
}

/** True when the settled `probe` differs from `baseline` in nothing but the
 *  mover's own cost. See the module header for the fail-closed argument. */
function isNoOpDelta(
    baseline: GameState,
    probe: GameState,
    moverId: string,
    spent: SpentCost,
    reading: "exact" | "observable" = "exact"
): boolean {
    const pair = comparedPair(baseline, probe, moverId, spent, reading);
    return pair !== null && deepEqual(pair.base, pair.settled);
}

/** Take the damage the move marked back off `settled` (one side of a
 *  `comparedPair`), and return the creatures it was marked on. Forgiven per
 *  creature: more `damageMarked` than on `base` (CR 120.3e), and the spent
 *  card's own entries in `damagedBySources`. Nothing else is touched, so a
 *  deathtouch mark, an infect counter, a damage history written on a
 *  PERMANENT source or a creature that left the battlefield all still read as
 *  differences. A non-creature that took marked damage forgives nothing. */
function forgiveMarkedDamage(
    base: GameState,
    settled: GameState,
    spent: SpentCost
): string[] {
    const damaged: string[] = [];
    const playerList = settled.players;
    for (let i = 0; i < playerList.length; i++) {
        const player = playerList[i];
        const basePlayer = base.players.find((p) => p.id === player.id);
        const cardList = player.battlefield;
        for (let j = 0; j < cardList.length; j++) {
            const card = cardList[j];
            const before = basePlayer?.battlefield.find(
                (c) => c.id === card.id
            );
            if (!before) continue;
            if ((card.damageMarked ?? 0) <= (before.damageMarked ?? 0)) {
                continue;
            }
            if (!isCreature(card)) return [];
            damaged.push(card.id);
            card.damageMarked = before.damageMarked;
            const sources = card.damagedBySources ?? [];
            const known = before.damagedBySources ?? [];
            if (
                spent.cardId !== undefined &&
                sources.length > known.length &&
                sources
                    .slice(known.length)
                    .every((id) => id === spent.cardId) &&
                deepEqual(sources.slice(0, known.length), known)
            ) {
                card.damagedBySources = before.damagedBySources;
            }
        }
    }
    return damaged;
}

/** Take the life the resolution made the MOVER lose back off `settled` (one
 *  side of a `comparedPair`), in place. CR 119.3 — a "lose life" effect
 *  adjusts the life total, and `recordLifeLost` bumps the per-turn tally by
 *  the same amount: both are forgiven together, and only when they moved
 *  together. A life GAIN, a tally that moved by another amount (a second
 *  loss offset by a gain, a loss on the tally only) and every opponent's life
 *  are left as they are, so the compare still reads them. A trigger the loss
 *  set off has already resolved in the probe and differs on its own; a mover
 *  who lost the game (CR 119.6, 704.5a) differs in `gameOver`. */
function forgiveOwnLifeLoss(
    base: GameState,
    settled: GameState,
    moverId: string
): void {
    const before = base.players.find((p) => p.id === moverId);
    const after = settled.players.find((p) => p.id === moverId);
    if (!before || !after) return;
    const lost = before.life - after.life;
    if (lost <= 0) return;
    const baseTally = base.lifeLostThisTurn?.[moverId] ?? 0;
    const tally = settled.lifeLostThisTurn;
    if ((tally?.[moverId] ?? 0) - baseTally !== lost || !tally) return;
    after.life = before.life;
    const restored = { ...tally };
    if (baseTally > 0) restored[moverId] = baseTally;
    else delete restored[moverId];
    if (Object.keys(restored).length > 0 || base.lifeLostThisTurn) {
        settled.lifeLostThisTurn = restored;
    } else {
        delete settled.lifeLostThisTurn;
    }
}

/** The leaf question of {@link isDominatedNoOpMove}: the settled `probe` is
 *  the baseline but for the mover's cost and life the mover lost, or — with
 *  `enumerate` — but for marked damage that cannot become lethal this turn. */
function isDominatedDelta(
    baseline: GameState,
    probe: GameState,
    moverId: string,
    spent: SpentCost,
    enumerate: MoveEnumerator | undefined
): boolean {
    const pair = comparedPair(baseline, probe, moverId, spent, "exact");
    if (!pair) return false;
    forgiveOwnLifeLoss(pair.base, pair.settled, moverId);
    if (deepEqual(pair.base, pair.settled)) return true;
    if (!enumerate) return false;
    const damaged = forgiveMarkedDamage(pair.base, pair.settled, spent);
    if (damaged.length === 0 || !deepEqual(pair.base, pair.settled)) {
        return false;
    }
    return markedDamageCannotBecomeLethal(probe, moverId, damaged, enumerate);
}

/** Per-permanent layer LEDGER: the holds, timestamps and seqs an effect writes
 *  to say how a characteristic came to be, never the characteristic itself.
 *  Re-applying an effect the permanent already wears appends to every one of
 *  them and changes nothing a player can see (CR 613.7 orders effects; it is
 *  the resulting characteristics that are the object's, CR 109.3). */
const LAYER_LEDGER_INSTANCE_KEYS = [
    "abilityLossHolds",
    "typeLineHolds",
    "colorOverrideSeq",
] as const;

/** The `"observable"` reading of {@link isNoOpDelta}, in place: each
 *  battlefield permanent gains what its layers PRODUCE (effective P/T,
 *  CR 613.4; colours, CR 613.1e; whether its abilities are suppressed,
 *  CR 613.1f) and loses the ledger that produced it, and the registry loses the
 *  layer-7 entries locked onto instances, whose whole effect is the P/T read
 *  just taken (CR 611.2c — a resolved effect's affected set is fixed when it
 *  begins). Types, subtypes, keywords and granted abilities are already
 *  materialised on the instance by the layer sync and compared as they stand.
 *  Everything else stays exact, so an effect of any other kind still reads as
 *  a change. */
function readObservableCharacteristics(state: GameState): void {
    const readings = new Map<CardInstanceState, Record<string, unknown>>();
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const player = playerList[i];
        const cardList = player.battlefield;
        for (let j = 0; j < cardList.length; j++) {
            const card = cardList[j];
            readings.set(card, {
                observedColors: STATIC_EFFECT_CTX.getColors(card),
                observedSuppressed:
                    (card.abilitiesSuppressedBy?.length ?? 0) > 0,
                ...(isCreature(card)
                    ? { observedPT: getEffectivePT(state, card) }
                    : {}),
            });
        }
    }
    readings.forEach((reading, card) => {
        const bag = card as unknown as Record<string, unknown>;
        for (let i = 0; i < LAYER_LEDGER_INSTANCE_KEYS.length; i++) {
            const key = LAYER_LEDGER_INSTANCE_KEYS[i];
            delete bag[key];
        }
        delete bag.abilitiesSuppressedBy;
        if (card.indefiniteSubtypeSet) {
            const set = { ...card.indefiniteSubtypeSet };
            delete set.seq;
            bag.indefiniteSubtypeSet = set;
        }
        Object.assign(bag, reading);
    });
    if (state.continuousEffects) {
        state.continuousEffects = state.continuousEffects.filter(
            (entry) =>
                !(entry.layer === 7 && entry.affected.kind === "instances")
        );
    }
}

/** Strip the ignore lists in place and remove whatever the announcement SPENT
 *  from the zone it occupies on each side (a cast card: hand on the baseline,
 *  graveyard/exile on the probe; a sacrificed source: the mover's battlefield on
 *  the baseline, their graveyard on the probe), so "this was paid" is not itself
 *  read as a delta. Returns the state, or `null` when what was spent can't be
 *  accounted for on the probe side. */
function normalize(
    state: GameState,
    moverId: string,
    spent: SpentCost,
    side: "base" | "probe"
): GameState | null {
    stripBookkeeping(state, moverId);
    return forgiveSpentCost(state, moverId, spent, side);
}

/** Delete, in place, every key the ignore lists name: the state's
 *  (`IGNORED_STATE_KEYS`), every player's (`IGNORED_PLAYER_KEYS`), the
 *  mover's (`IGNORED_MOVER_PLAYER_KEYS`) and every
 *  card instance's in every zone and on the stack (`IGNORED_INSTANCE_KEYS`).
 *  What is left is what a fail-closed `deepEqual` compares. Shared with the
 *  sequencing proof (`sequencingDominance.ts`, issue #10645), which compares
 *  two lines of play under the same bookkeeping argument. */
export function stripBookkeeping(state: GameState, moverId: string): void {
    const bag = state as unknown as Record<string, unknown>;
    for (let j = 0; j < IGNORED_STATE_KEYS.length; j++) {
        const key = IGNORED_STATE_KEYS[j];
        delete bag[key];
    }

    const playerList = state.players;
    for (let j = 0; j < playerList.length; j++) {
        const player = playerList[j];
        for (let k = 0; k < IGNORED_PLAYER_KEYS.length; k++) {
            delete (player as unknown as Record<string, unknown>)[
                IGNORED_PLAYER_KEYS[k]
            ];
        }
        if (player.id === moverId) {
            const pbag = player as unknown as Record<string, unknown>;
            for (let k = 0; k < IGNORED_MOVER_PLAYER_KEYS.length; k++) {
                const key = IGNORED_MOVER_PLAYER_KEYS[k];
                delete pbag[key];
            }
        }
        const zoneList = [
            player.hand,
            player.library,
            player.graveyard,
            player.exile,
            player.battlefield,
        ];
        for (let k = 0; k < zoneList.length; k++) {
            const zone = zoneList[k];
            for (let m = 0; m < zone.length; m++) {
                const card = zone[m];
                const cbag = card as unknown as Record<string, unknown>;
                for (let i2 = 0; i2 < IGNORED_INSTANCE_KEYS.length; i2++) {
                    const key = IGNORED_INSTANCE_KEYS[i2];
                    delete cbag[key];
                }
            }
        }
    }
    const itemList = state.stack;
    for (let j = 0; j < itemList.length; j++) {
        const item = itemList[j];
        const ibag = item as unknown as Record<string, unknown>;
        for (let k = 0; k < IGNORED_INSTANCE_KEYS.length; k++) {
            const key = IGNORED_INSTANCE_KEYS[k];
            delete ibag[key];
        }
    }
}

/** The spent-cost half of `normalize`: the cast card or the sacrificed source
 *  taken off both sides. `null` when what was spent cannot be accounted for. */
function forgiveSpentCost(
    state: GameState,
    moverId: string,
    spent: SpentCost,
    side: "base" | "probe"
): GameState | null {
    const spentCardId = spent.cardId;
    const permanents = spent.permanents ?? [];
    if (spentCardId === undefined && permanents.length === 0) return state;
    const mover = state.players.find((p) => p.id === moverId);
    if (!mover) return null;
    for (let i = 0; i < permanents.length; i++) {
        if (!forgiveSpentPermanent(state, mover, permanents[i], side)) {
            return null;
        }
    }
    if (spentCardId === undefined) return state;
    if (side === "base") {
        const i = mover.hand.findIndex((c) => c.id === spentCardId);
        if (i === -1) return null;
        mover.hand.splice(i, 1);
        return state;
    }
    // Probe side: the spell has left the stack — a normal cast lands in the
    // graveyard, an exile-on-resolve one (flashback, rebound) in exile. If it
    // is in NEITHER (it stuck on the battlefield, bounced back to hand, …) the
    // move is not a pure cost and nothing is stripped, so the compare fails.
    // CR 113.6b — nor is a card that lands in exile where an ability of its
    // own functions (`functionsInExile`): it waits there on that ability, a
    // live object rather than the spent spell.
    const zoneList2 = [mover.graveyard, mover.exile];
    for (let j = 0; j < zoneList2.length; j++) {
        const zone = zoneList2[j];
        const i = zone.findIndex((c) => c.id === spentCardId);
        if (i !== -1) {
            if (zone === mover.exile && functionsInExile(zone[i])) return null;
            zone.splice(i, 1);
            return state;
        }
    }
    return null;
}

/** One sacrificed permanent of {@link SpentCost} taken off one side of the
 *  compare, with the bookkeeping its departure writes. `false` when it is not
 *  where a plain sacrifice leaves it. */
function forgiveSpentPermanent(
    state: GameState,
    mover: GameState["players"][number],
    spent: SpentPermanent,
    side: "base" | "probe"
): boolean {
    const spentId = spent.id;
    // CR 118.1 / 601.2h / 701.21 (issue #3424) — a sacrifice paid as cost:
    // the activation's own source, or a mana source the tap plan gave up.
    // Symmetric with the cast card in `forgiveSpentCost`: the source sits
    // on the mover's battlefield before the announcement and in their
    // graveyard after paying, so removing it from BOTH sides leaves exactly
    // what the RESOLUTION did. Issue #10219 — the mover's EXILE is also
    // accepted on the probe, when the resolution exiled the mover's own
    // graveyard (CR 406.2) and the spent source with it: see the module
    // header's narrowings. Anywhere else on the probe (regenerated back,
    // bounced, still on the battlefield because a replacement effect took
    // it) is not the plain cost this forgives: `false`, and the move is
    // left searchable.
    if (side === "base" || !removeSpentSourceOnProbe(mover, spentId)) {
        const from = side === "base" ? mover.battlefield : mover.graveyard;
        const i = from.findIndex((c) => c.id === spentId);
        if (i !== -1) from.splice(i, 1);
        // CR 111.7 / 704.5d — a sacrificed TOKEN ceases to exist in the
        // graveyard: on the probe it is absent from every zone, which is
        // exactly where the plain cost leaves it. Anywhere else is not.
        else if (
            side === "base" ||
            !spent.wasToken ||
            findCardInAnyZone(state, spentId)
        ) {
            return false;
        }
    }
    // The three side effects that departure writes, dropped for the reason
    // `ECHOED_BOOKKEEPING_KEYS` gives one level up: each sits one line from
    // the zone move just forgiven, and the PRIMARY change any of them could
    // mask — some OTHER permanent leaving the battlefield — is still
    // compared in full as a zone difference on both sides. Two of the three
    // are more than bookkeeping, and are priced as accepted narrowings in
    // the module header rather than as costless echoes.
    delete state.lastKnownCopiable?.[spentId];
    // A map the departure CREATES when it is the turn's first: an empty
    // `{}` on the probe against an absent key on the baseline is the same
    // "the engine has been here" artefact `IGNORED_INSTANCE_KEYS` solves
    // for the layer memos, so drop the key once its last entry is gone.
    if (
        state.lastKnownCopiable &&
        Object.keys(state.lastKnownCopiable).length === 0
    ) {
        delete state.lastKnownCopiable;
    }
    // "A permanent you controlled left the battlefield this turn", set on
    // the CONTROLLER by the same departure — what revolt reads (an ability
    // word with no rules entry of its own, CR 207.2c). Turning revolt on
    // is a small real payoff, not pure bookkeeping (see the module header's
    // narrowings); it is dropped because the flag is unreachable otherwise
    // — the cost raises it on every self-sacrifice, so comparing it would
    // make nothing in this class provable. The OPPONENT's copy is untouched
    // and still compared, so a resolution that reached their board cannot
    // hide here.
    delete (mover as unknown as Record<string, unknown>)
        .permanentYouControlledLeftThisTurn;
    // A single global tally the spent permanent's departure bumped whatever
    // its types, so it is dropped on both sides for every self-sacrifice.
    delete (state as unknown as Record<string, unknown>)
        .permanentsToGraveyardThisTurn;
    // `deathsThisTurn` is a single global tally, so it cannot be un-bumped
    // for one instance: drop it on both sides, and only when the spent
    // permanent was the creature whose death bumped it (CR 700.4). Inert
    // for a non-creature source, which never moves it at all.
    if (spent.wasCreature) {
        delete (state as unknown as Record<string, unknown>).deathsThisTurn;
        // The same departure bumps the per-owner nontoken-creature tally
        // on the mover (CR 700.4): the spent creature is the mover's own,
        // so drop the mover's copy on both sides. The opponent's copy is
        // untouched and still compared.
        delete mover.nontokenCreaturesToGraveyardThisTurn;
        // Same for the per-controller tally (CR 700.4 + 603.10a).
        delete mover.creaturesDiedUnderControlThisTurn;
        delete mover.creaturesExiledUnderControlThisTurn;
    }
    // The mover's per-turn sacrifice record (CR 701.21a), which the same
    // departure appends to whatever the spent permanent's types.
    delete mover.sacrificedThisTurn;
    return true;
}

/** Issue #10219 — the probe-side reading of a self-sacrificed source that the
 *  resolution moved on from the mover's graveyard to their exile (an "exile
 *  target player's graveyard" aimed at the mover, CR 406.2): strip it from
 *  exile and un-count its one graveyard departure (`noteGraveyardDeparture`
 *  bumped `leftGraveyardThisTurn` for it), so what is left is exactly what
 *  else the resolution did. `false` when the source is not in the mover's
 *  exile — the caller then reads the graveyard as before. */
function removeSpentSourceOnProbe(
    mover: GameState["players"][number],
    spentPermanentId: string
): boolean {
    const i = mover.exile.findIndex((c) => c.id === spentPermanentId);
    if (i === -1) return false;
    mover.exile.splice(i, 1);
    const left = (mover.leftGraveyardThisTurn ?? 0) - 1;
    if (left > 0) mover.leftGraveyardThisTurn = left;
    else delete mover.leftGraveyardThisTurn;
    return true;
}

/** Structural deep equality treating `undefined` and an absent key as the same
 *  value (the engine writes both). Object key ORDER is irrelevant; array order
 *  is significant — a reordered zone is a difference, which is the safe way
 *  round. `CardInstanceState.card` is shared by reference across clones
 *  (`cloneGameState`), so definitions short-circuit on identity. */
export function deepEqual(a: unknown, b: unknown): boolean {
    if (a === b) return true;
    if (typeof a !== typeof b) return false;
    if (typeof a === "number" && typeof b === "number") {
        return Number.isNaN(a) && Number.isNaN(b);
    }
    if (a === null || b === null) return false;
    if (typeof a !== "object" || typeof b !== "object") return false;
    const aIsArray = Array.isArray(a);
    if (aIsArray !== Array.isArray(b)) return false;
    if (aIsArray) {
        const av = a as unknown[];
        const bv = b as unknown[];
        if (av.length !== bv.length) return false;
        return av.every((v, i) => deepEqual(v, bv[i]));
    }
    const ao = a as Record<string, unknown>;
    const bo = b as Record<string, unknown>;
    const keys = new Set(Object.keys(ao).concat(Object.keys(bo)));
    // oxlint-disable-next-line tolaria/no-for-of -- a Map/Set with an early exit, which forEach cannot take (issue #10126)
    for (const key of keys) {
        if (ao[key] === undefined && bo[key] === undefined) continue;
        if (!deepEqual(ao[key], bo[key])) return false;
    }
    return true;
}

// ---------------------------------------------------------------------------
// Eligibility (cheap gate, runs before any clone)
// ---------------------------------------------------------------------------

/** `additionalCosts` members that are owed ONLY when the spell is cast from the
 *  GRAVEYARD for its flashback cost (CR 601.2a / 118.5). `applyProbeCast`
 *  takes the card out of the HAND, so on that path these are not owed at all
 *  and their presence must not refuse the probe — refusing it is what left
 *  Flash of Insight's provably-empty X = 0 branch (`lookDistribute look: 0`) in the
 *  move list, issue #1888 item 2. Every OTHER member is owed on a plain cast
 *  and `applyProbeCast` pays none of them, so any of them still fails closed. */
const FLASHBACK_ONLY_ADDITIONAL_COST_KEYS = new Set([
    "flashbackExileFromGraveyard",
]);

/** True when `costs` obliges nothing on a cast FROM HAND — either absent, or
 *  made up exclusively of flashback-only members. Keyed on the set of PRESENT
 *  keys rather than a list of "safe" ones, so a member added tomorrow is
 *  unknown and fails CLOSED (the probe is refused), matching the fail-closed
 *  default the whole module is built on. */
function additionalCostsAreVacuousFromHand(costs: object | undefined): boolean {
    if (costs === undefined) return true;
    return Object.entries(costs).every(
        ([key, value]) =>
            value === undefined || FLASHBACK_ONLY_ADDITIONAL_COST_KEYS.has(key)
    );
}

/** Cheap pre-filter: is `move` even the SHAPE of thing a dominance probe may
 *  drop? Exported so `enumerateMoves` can skip the clone entirely for the
 *  overwhelming majority of moves. */
export function isProbeEligibleMove(
    state: GameState,
    pid: string,
    move: Move
): boolean {
    return probeEligible(state, pid, move, false);
}

/** {@link isProbeEligibleMove}'s body. `admitLoyaltyTick` lifts exactly ONE
 *  refusal, the tick-up loyalty cost: {@link tickOnlyLoyaltyMovesDominated}
 *  prices the tick itself, against a sibling, so for it the tick is not an
 *  unaccounted payoff. Every other cost refusal stands. */
function probeEligible(
    state: GameState,
    pid: string,
    move: Move,
    admitLoyaltyTick: boolean
): boolean {
    if (move.kind === "cast-spell") {
        const player = state.players.find((p) => p.id === pid);
        const card = player?.hand.find((c) => c.id === move.cardInstanceId);
        if (!card) return false;
        // Board presence is a real delta — never probe a permanent spell.
        if (
            card.types.some((t) =>
                (PERMANENT_TYPES as readonly string[]).includes(t)
            )
        ) {
            return false;
        }
        // Same "the cost payment can BE the payoff" class as the activation
        // gate below (CR 601.2b/f, 118.3-5): the probe pays cast costs only
        // coarsely (tap plan, no pool accounting) and `applyProbeCast` pays no
        // ADDITIONAL cost at all — it never sacrifices/exiles the picked
        // permanent, never pays the life, never snapshots the picked card on
        // the stack item. A spell whose whole value comes from that payment
        // (LEA Sacrifice, ICE Burnt Offering: `getAdditionalSacrificeMv()`
        // returns `undefined`, so `resolve` early-returns and the pool never
        // moves) would resolve to nothing in the probe and be "proved"
        // dominated. Refuse the probe whenever the card declares ANY additional
        // cost. Deliberately keyed on the PRESENCE of the object rather than a
        // list of its members (`sacrificeFilter`, `exileFilter`, `payXLife`,
        // `payLife`, `xFromOpponentGraveyard`, `flashbackExileFromGraveyard`)
        // so a member added tomorrow fails CLOSED — the same fail-closed
        // default `isNoOpDelta`'s whole-state compare uses.
        const def = tryGetDefinition((card.card as { id?: string }).id ?? "");
        if (!additionalCostsAreVacuousFromHand(def?.additionalCosts))
            return false;
        // The two OTHER unmodelled cast costs the enumerator can actually
        // announce, both the same shape as the activation gate's
        // `cost.life !== undefined`:
        //   * Phyrexian life (CR 107.4f, `move.payLife`) — `applyProbeCast`
        //     never deducts it, so a "whenever you lose life" payoff the real
        //     cast would trigger is invisible to the probe.
        //   * Delve (CR 702.66) — the enumerator spends graveyard cards as a
        //     generic-mana offset, but the Move carries no picks and the probe
        //     exiles nothing, so a graveyard-leaves / exile payoff is invisible
        //     too. Refused on the KEYWORD, not on whether this particular tap
        //     plan happened to consume fuel — fail closed.
        // (Alternative / evoke costs, CR 118.9 / 702.74a, need no gate: the
        // cast Move carries no alternative-cost id, so the bot never announces
        // one. A flashback cast is already refused — the card is in the
        // graveyard, not the hand, so the `card` lookup above fails.)
        if (move.payLife !== undefined && move.payLife > 0) return false;
        if (genericFuelOf(card)) return false;
        return true;
    }
    if (move.kind === "activate-ability") {
        const source = findPermanent(state, move.cardInstanceId);
        if (!source) return false;
        const ability = abilityOf(source, move.abilityId);
        if (!ability) return false;
        // Mana abilities never use the stack, and the pool is an ignored term.
        if (!ability.useStack) return false;
        const cost = ability.cost;
        // CR 118.1 / 601.2h / 701.21 (issue #3424) — "Sacrifice this permanent:"
        // USED to be refused here alongside every other give-up-a-permanent
        // shape, on the argument that paying the cost can BE the payoff. That
        // argument is about the payoff and the refusal was about the COST
        // SHAPE, so it also exempted an activation whose settled outcome is
        // nothing at all: the bot gave up the source, the ability was countered
        // on resolution for having no legal target (CR 608.2b), and no seam
        // refused the move.
        //
        // The refusal is now a statement about the payoff, and it is the PROBE
        // that makes it: `applyProbeActivation` pays this one leg EXACTLY —
        // through `removePermanentTo`, with its events, its triggers and its
        // echoes — so a death trigger, a graveyard filler or a
        // sacrifice-in-response payoff all register as real deltas and block
        // the prune on their own. Only an activation that spends its source and
        // settles to nothing is provable, which is the shape that is never
        // worth making.
        //
        // What the probe still cannot pay is a victim it would have to CHOOSE
        // or a tax it does not know about, so the self-sacrifice leg is
        // admitted only when it is the WHOLE give-up-a-permanent cost:
        //   * `sacrificeFilter` names a separate victim (refused below anyway);
        //   * `returnUnblockedAttacker` is Ninjutsu's return leg (CR 702.49a),
        //     a second permanent the probe never gives back;
        if (cost.sacrifice && cost.returnUnblockedAttacker) return false;
        // A static additional-sacrifice tax (Drought, CR 118.3) is refused for
        // EVERY activation, not only a self-sacrificing one: the tax comes from
        // another permanent's static effect and keys off the activation's MANA
        // cost — Drought taxes any ability with a {B} pip, `sacrifice` leg or
        // not — so scoping the check to `cost.sacrifice` would leave a plain
        // `{B}, {T}:` ability probed with its Swamp never given up, and the
        // probe's world richer than the real payment. That is the one direction
        // that wrongly "proves" a no-op.
        if (
            getStaticAdditionalSacrifices(state, cost.mana, source, "ability")
                .length > 0
        ) {
            return false;
        }
        // Any OTHER cost whose PAYMENT can be the payoff (a death trigger, a
        // graveyard filler, a loyalty tick) is out of scope for the probe.
        return !(
            cost.sacrificeFilter ||
            // CR 602.1a — "Return an Elf you control to its owner's hand"
            // names a separate permanent the probe never gives back, and
            // re-buying its enters-the-battlefield effect can BE the point.
            cost.returnToHandFilter ||
            // CR 701.13a — "Exile a creature you control" spends a separate
            // permanent the same way.
            cost.exileFilter ||
            cost.tapOtherFilter ||
            cost.discardFilter ||
            cost.discardThis ||
            // CR 118.1 / 601.2h — "Exile this permanent" spends the source
            // itself, and the payoff of spending it can BE the point (Feldon's
            // Cane trades the artifact for a whole graveyard). Same exclusion
            // as `sacrifice`, its graveyard-bound twin.
            cost.exileThis ||
            // CR 602.1a — "Return this permanent to its owner's hand" spends
            // the source's board presence, and re-buying an enters-the-
            // battlefield effect (or dodging removal) can BE the point. Same
            // exclusion as `sacrifice` and `exileThis`, its two twins.
            cost.returnThisToHand ||
            cost.discardLastDrawn ||
            cost.discardAtRandom !== undefined ||
            cost.exileFromGraveyard ||
            // CR 701.61a — forage spends a Food or three graveyard cards, and
            // either can be the payoff.
            cost.forage ||
            // CR 118.1 / 701.13a — the probe does not pay "Exile the top card
            // of your library", and the exiled card can BE the payoff (its mana
            // value read back as X).
            cost.exileTopOfLibrary ||
            cost.removeCounter ||
            cost.addCounter ||
            cost.life !== undefined ||
            // CR 606.4 — a tick up is a payoff of its own. Counters taken off buy
            // nothing but the resolution the probe reads, so a minus with no
            // effect is proved like any other no-op.
            (!admitLoyaltyTick &&
                cost.loyalty !== undefined &&
                cost.loyalty >= 0)
        );
    }
    // Issue #4441 — only a cast or a printed-ability activation is probed (a
    // GRANTED activation is not); listed, so a new Move kind reds `check:ts`
    // until someone decides.
    switch (move.kind) {
        case "pass":
        case "mulligan":
        case "mulligan-bottom":
        case "resolution-choice":
        case "may-pay":
        case "land-entry":
        case "draw-replacement":
        case "replacement-order":
        case "miracle-reveal":
        case "madness-decline":
        case "rebound-decline":
        case "name-card":
        case "number-choice":
        case "random-reveal-ack":
        case "play-land":
        case "summon-companion":
        case "turn-face-up":
        case "plot":
        case "unlock-half":
        case "foretell":
        case "suspend":
        case "activate-granted-ability":
        case "activate-mana-ability":
        case "submit-target":
        case "declare-attackers":
        case "declare-blockers":
        case "repeat-loop":
        case "shortcut-response":
            return false;
        default:
            return assertNever(move, "Move kind in isProbeEligibleMove");
    }
}
