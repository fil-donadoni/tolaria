/**
 * Blade-scenario suite — types (issue #1427, PRD #1423, map #1256).
 *
 * The blade suite is the CORRECTNESS METRIC for the AI effort: a small,
 * hand-curated set of positions where a human can say, without hedging, what
 * the bot ought to do. It is deliberately a CODE-SIDE registry (not the
 * `debugScenarios` DB table): a blade entry is a regression assertion that
 * must travel in git with the engine change it guards, be reviewable in a
 * diff, and be reproducible on any machine with no deployment attached.
 *
 * Every entry is fully deterministic: a fixed `iterations` budget (NEVER
 * `timeMs` — wall-clock makes the result machine-dependent) and an explicit
 * seed list. Same registry + same seeds => byte-identical chosen move.
 */

import type { ScenarioSpec } from "../../../debugScenarioSpec";
import type { GameState } from "../../state";
import type { Move } from "../../moves";
import type { Discriminant, VerdictClassification } from "../verdicts/types";
import type { AuditTheme } from "./auditThemes";

/** Which seat the search runs for. Mirrors `ScenarioSpec`'s own vocabulary:
 *  `me` is `players[0]` (the scenario author's seat, and the active player),
 *  `opp` is `players[1]`. */
export type BladeSeat = "me" | "opp";

/** Blade tiers. `must` is a BLOCKING CI check — a regression there is a real
 *  regression. `stretch` is REPORT-ONLY: positions the bot is not expected to
 *  solve yet, tracked so progress (and regression) is visible without gating
 *  the merge. */
export type BladeTier = "must" | "stretch";

/**
 * A structural, name-based matcher for the move the bot chose.
 *
 * Structural-by-NAME, never by instance id: a scenario spec places cards by
 * card name, so the expectation is written in the same vocabulary and the
 * runner resolves name → the set of instance ids present in the BUILT state.
 * That keeps entries readable and immune to instance-id allocation changes.
 *
 * Matching is PARTIAL: only the fields present are checked. `{ kind: "pass" }`
 * matches any pass; `{ kind: "cast-spell", card: "Lightning Bolt" }` matches
 * that cast regardless of its targets or tap plan.
 */
export type MoveMatcher = {
    /** Required. The move kind, exactly as in the `Move` union. */
    kind: Move["kind"];
    /** Card NAME the move acts with (the cast/activated/played card, or one of
     *  the declared attackers/blockers). Matches when ANY instance of that
     *  name is among the move's acting cards. */
    card?: string;
    /** Several card NAMES that must ALL appear among the move's acting cards
     *  (multi-card moves: `declare-attackers`, `declare-blockers`,
     *  `resolution-choice`). Still partial — extra cards are allowed. */
    cards?: string[];
    /** Target NAME — a card name, or the literal `"me"` / `"opp"` for a player
     *  target. Matches when ANY of the move's targets resolves to it. */
    target?: string;
    /** Expected boolean for the yes/no move kinds (`may-pay`, `land-entry`,
     *  `draw-replacement`, `miracle-reveal` — there it is the reveal). */
    accept?: boolean;
    /** An OPTION id that must be among a `resolution-choice` move's submitted
     *  `cardInstanceIds` (issue #2306) — an `option-pick` / `trigger-mode`
     *  answer's author-supplied semantic id ("protection-blue", the mode id
     *  from `protectionColorModes`), never a card name. Named `option` rather
     *  than reusing `card`/`cards` because `instanceIdsForName` cannot
     *  resolve it (it names no card at all) and because `cardInstanceIds` on
     *  this move kind is genuinely overloaded — a zone-pick's ids ARE real
     *  card instance ids, an option-pick's are not. On a `replacement-order`
     *  move (CR 616.1) it is the offered effect's candidate id
     *  (`replacementCandidateId`: `damageRedirections|0` for the first
     *  one-shot shield). */
    option?: string;
    /** CR 701.22 / 701.25 / 701.44a (issue #2996) — card NAMES that must ALL
     *  appear among a `resolution-choice` move's `secondZoneIds`: the looked-at
     *  cards an ordered-top answer sends AWAY (the bottom of the library for
     *  scry, the graveyard for surveil and Explore's keep-or-bin tail).
     *
     *  Its own field rather than a reuse of `cards`, because on this move kind
     *  the two lists are the whole decision: `cards` checks what was KEPT, this
     *  checks what was BINNED, and an entry that only pinned the kept half
     *  would pass on the exact answer it was written to forbid. Still partial —
     *  extra binned cards are allowed; use `expect.mustNot` to rule one out.
     *
     *  `second: []` is meaningful and asserts the opposite: nothing was sent
     *  away (the keep-everything answer). */
    second?: string[];
    /** CR 118.3 / 601.2g (issue #3530) — the card NAMES a `cast-spell` /
     *  `activate-ability` move's TAP PLAN pays with, as an EXACT multiset:
     *  every planned source must be named and every name must be used, so
     *  `taps: ["Forest", "Forest"]` accepts the payment off two Forests and
     *  refuses the one off the depletion land beside them.
     *
     *  Exact rather than partial — the `second` field's rationale, and for a
     *  sharper reason. Since issue #3530 a cast whose payment involves a finite
     *  mana source enumerates TWO candidates differing only in this field, so a
     *  partial match would accept both and the entry would state no preference
     *  at all: the matcher would be vacuous on exactly the decision it was
     *  written to pin. A converter entry (`abilityId`, CR 602.1) names the
     *  permanent whose ability is activated, which is the card the plan reads
     *  as tapping. */
    taps?: string[];
    /** CR 107.3 (issue #8271) — the X a `cast-spell` / `activate-ability` move
     *  announces, exactly. Its own field because X is the whole decision on an
     *  X spell: without it, "the least X that sweeps" fell to a `predicate`,
     *  which the verdict derivation cannot read. */
    x?: number;
    /** CR 602.1 (issue #8271) — the activated ability's id on an
     *  `activate-ability` move, for a permanent with several: a planeswalker's
     *  loyalty abilities, a land's mana and draw abilities. */
    ability?: string;
};

/**
 * What the entry asserts about the chosen move. Exactly one of the three
 * shapes:
 *   - `moves`     — the chosen move must match AT LEAST ONE matcher (the
 *                   "these are all acceptable best plays" shape);
 *   - `mustNot`   — the Must-not: the chosen move must match NONE (the
 *                   "whatever it does, not this" shape — cheaper to write
 *                   when the good play is ambiguous but the blunder is not).
 *                   Formerly `forbidden` (issue #13802); that key is refused
 *                   at run time (`assertCurrentExpectationKeys`);
 *   - `predicate` — an escape hatch for a position whose correctness is a
 *                   property of the move, not its shape.
 */
export type BladeExpectation =
    | { moves: MoveMatcher[]; mustNot?: never; predicate?: never }
    | { mustNot: MoveMatcher[]; moves?: never; predicate?: never }
    | {
          predicate: (move: Move | null, state: GameState) => boolean;
          /** Human-readable statement of what the predicate demands — printed
           *  on failure, since a closure cannot describe itself. */
          describe: string;
          moves?: never;
          mustNot?: never;
      };

/**
 * One step of a blade entry's `setup` — a small declarative move applied to
 * the BUILT state, through the REAL engine, before the search starts
 * (issue #1487, ADR 0070 §4).
 *
 * A `ScenarioSpec` can only describe a board. A position whose decision is a
 * trigger on the stack (or a live pending choice) does not exist the moment
 * the board is built; `setup` walks it forward to that decision.
 *
 * THE INVARIANT: a step that finds no purchase in the real engine THROWS
 * (`BladeSetupError`, `setup.ts`). There is NO fallback that builds the state
 * "as if" — a silent fallback would run the search on a position other than
 * the one written, which is the whole failure mode this shape exists to avoid.
 */
export type BladeSetupStep =
    /** Make the named battlefield permanent's enters-the-battlefield trigger
     *  fire, through the engine's own emitter + trigger collection/placement
     *  (CR 603.2/603.6). The trigger ends up on the stack UNRESOLVED, so the
     *  seat with priority may respond to it — the Stifle-on-its-own-trigger
     *  shape. Throws when the name matches no (or more than one) battlefield
     *  permanent, or when it puts nothing on the stack.
     *
     *  `watcher` (issue #9694) names a DIFFERENT battlefield permanent whose
     *  "whenever another creature enters" trigger the event must fire (CR
     *  603.6a) — the entering creature itself may trigger nothing. The throw
     *  then checks the watcher's triggers, not the entering card's. */
    | {
          kind: "etb-trigger";
          card: string;
          controller?: BladeSeat;
          watcher?: string;
      }
    /** Resolve the top of the stack through the real `resolveTopOfStack`
     *  (CR 608). Throws on an empty stack. */
    | { kind: "resolve-top" }
    /** Discard the named card from a seat's HAND through the real discard
     *  chokepoint (`discardToGraveyard`, gre/state.ts) plus the engine's own
     *  post-action trigger scan (`processPendingActionTriggers`), so every
     *  discard-triggered replacement and trigger is the one a live game
     *  applies (CR 701.9).
     *
     *  Added for issue #2983, whose positions are the two reflexive CAST
     *  WINDOWS. Before it, NO setup step could reach an open Madness window
     *  (CR 702.35a) at all: `activate` refuses any ability whose cost stops at
     *  a decision, and a discard cost always opens `pendingActivation` (even
     *  with a single card in hand); and `declare-attackers` walks the combat
     *  forward by PASSING priority, which in an open madness window is itself
     *  the decline — it bins the card and the window is gone (CR 702.35a).
     *  So a whole shipped mechanic had no expressible blade position.
     *
     *  Leaves the reflexive trigger ON THE STACK unresolved; pair it with a
     *  `resolve-top` step to open the cast window itself, exactly as the
     *  `activate` + `resolve-top` fetchland pair reaches a live search-library
     *  choice. Throws when the seat's hand holds no (or more than one) card of
     *  that name. */
    | { kind: "discard"; card: string; controller?: BladeSeat }
    /** Answer the head `PendingChoice` with the named cards, through the
     *  search's own applier (`applyMoveInSearch`'s `resolution-choice` case —
     *  `applyPendingChoiceSubmit`, the resolver the `submitResolutionChoice`
     *  mutation drives), so the suspended resolution resumes exactly as a live
     *  answer resumes it (CR 608.2).
     *
     *  Added for issue #3545: a spell whose decision under test sits BEHIND an
     *  earlier mandatory pick (Frantic Search's "discard two" before its
     *  "untap up to three lands") had no expressible position — the earlier
     *  pick is itself the root decision, and no step could answer it. Names are
     *  matched against the choice's own eligible pool, one distinct instance
     *  per repeated name. Throws when no choice is pending, when a name has no
     *  (or too few) eligible instances, or when the answer leaves the SAME
     *  choice still at the head (the resolver rejected it). */
    | { kind: "choose"; cards: string[] }
    /** Answer the head may-pay through the search's own applier, for the seat
     *  it is owed to. Issue #3657: a chain of "may copy" answers has no other
     *  expressible walk. Throws when the head choice is not a may-pay, or when
     *  the answer leaves it at the head. */
    | { kind: "answer-may-pay"; accept: boolean }
    /** Answer the head OPTION pick with one of its option ids (an
     *  `option-pick`'s author-supplied id — "cast" on a cast-during-resolution
     *  offer, CR 608.2g), through the search's own applier. Issue #9148: the
     *  free cast's TARGET pick sits behind its Cast / Decline offer, and
     *  `choose` names cards, never options. Throws when no pending choice
     *  offers that id, or when the answer leaves it at the head. */
    | { kind: "choose-option"; option: string }
    /** Answer the head `trigger-order` choice (CR 603.3b) through the search's
     *  own applier. `resolveFirst` names the triggers' SOURCE cards, the one
     *  that resolves first (topmost) first, and must name every trigger the
     *  choice orders. Issue #9698: a choice the search answers with ONE
     *  canonical order (`choiceCandidates.ts`) sat in front of every position
     *  two different own triggers open — a bounce land entering beside an
     *  "untap it" trigger — and `choose` names cards, never stack items.
     *  Throws when no trigger-order choice is pending, when a name matches no
     *  (further) trigger of the slice, or when the names do not cover it. */
    | { kind: "order-triggers"; resolveFirst: string[] }
    /** Submit an engine-raised target selection (a spell copy's retarget,
     *  CR 707.10c) naming a seat, through the search's own applier, for the
     *  seat it is owed to. Throws when no selection is pending, or when that
     *  seat is not among the submissions the engine offers. */
    | { kind: "submit-player-target"; target: BladeSeat }
    /** Submit the pending target selection (a trigger's CR 603.3d target,
     *  raised as it goes on the stack) naming ONE target — a seat
     *  (`me`/`opp`) or a card NAME, the same vocabulary `cast`'s and
     *  `activate`'s `target` speak — through `enumerateMoves`' own
     *  `submit-target` moves and the search's applier, for the seat the
     *  selection is owed to. Issue #9695: a position BEHIND a raised card
     *  target (an evoked Solitude's exile trigger, then its sacrifice
     *  trigger left alone on the stack) had no expressible walk —
     *  `submit-player-target` names seats only. Throws when no selection is
     *  pending, or when not exactly one single-target submission matches. */
    | { kind: "submit-target"; target: BladeSeat | string }
    /** Activate the named battlefield permanent's activated ability through
     *  the REAL activation path (`activateAbilityOnState`, `gre/activation.ts`
     *  — the exact function the `activateAbility` mutation calls), so every
     *  legality check and every cost is the one a live game applies (CR 602).
     *  The ability ends up on the stack UNRESOLVED; pair it with a
     *  `resolve-top` step to reach the decision its resolution opens (a
     *  fetchland's live search-library choice, CR 701.23).
     *
     *  `ability` names the ability id and may be omitted when the card has
     *  exactly one stack-using activated ability. Throws when the name matches
     *  no (or more than one) battlefield permanent, when the ability id is
     *  ambiguous or unknown, when the real path rejects the activation, and
     *  when the activation does not reach the stack (an ability whose costs
     *  need further input — mana payment, a cost choice, target selection —
     *  is not a position `setup` can walk forward on its own) UNLESS `target`
     *  is given.
     *
     *  `target` (issue #2306) pins WHICH legal target the activation takes —
     *  a seat (`me`/`opp`) for a player target, else a card NAME for a
     *  permanent/spell target — for a TARGETED ability (Mother of Runes'
     *  "target creature you control …"), which `activateAbilityOnState` alone
     *  can never reach the stack for: it always opens `pendingTarget`, even
     *  with exactly one legal target (CR 601.2c is never auto-resolved in
     *  this engine — see PR #2757), so the raw path throws
     *  "stopped at a payment/target decision" every time. When `target` is
     *  set, the step instead goes through the SAME production seam the
     *  `cast` step below uses — `enumerateMoves` (the legality gate: only
     *  legal, FULLY-targeted activations) + `applyMoveInSearch` (the exact
     *  application the search itself replays an activation with) — so a
     *  targeted ability reaches the stack the same way a human's `activate` +
     *  `selectTarget` clicks would, without re-implementing the target-commit
     *  flow by hand. Throws when no legal activation targets `target`, and
     *  — rather than guess — when more than one still matches (narrow with
     *  `ability`).
     *
     *  `zone: "hand"` addresses a HAND-source ability instead —
     *  CR 113.6b / 702.29a, the `activateFromHand` opt-in Cycling and Ninjutsu
     *  declare. It is the exact twin of the enumerator's own zone gate
     *  (`enumerateAbilityMoves`, `gre/moves.ts`): without it the
     *  ONLY position a cycled trigger (CR 702.29c) could be reached from was a
     *  hand-built one, which ADR 0070 §4 forbids — so Landstill's key line,
     *  Decree of Justice's cycled "you may pay {X}", had no expressible blade
     *  position at all. The hand branch runs the SAME `activateAbilityOnState`
     *  the battlefield branch does, never the `enumerateMoves` +
     *  `applyMoveInSearch` seam `target` uses: that seam pays a mana cost
     *  through the search's coarse model (the move's `tapPlan` and its
     *  `poolDraw`), never the real payment the live commit makes.
     *  Throws when the seat's hand holds no (or more than one) card of that
     *  name, when the ability does not function from the hand, and — as on the
     *  battlefield — when the activation stops at a payment decision instead
     *  of the stack, which for a hand ability means its mana had to be TAPPED:
     *  pre-float it in the spec's `manaPool`. `target` is rejected here. */
    | {
          kind: "activate";
          card: string;
          ability?: string;
          controller?: BladeSeat;
          target?: BladeSeat | string;
          zone?: "battlefield" | "hand";
      }
    /** Cast the named card from a seat's hand through the REAL move pipeline
     *  (issue #1490, ADR 0070 §4), leaving the spell on the stack UNRESOLVED —
     *  the archetypal RESPONSE position a `ScenarioSpec` cannot express (a
     *  hand-seeded stack item can describe a spell the engine could never have
     *  cast; §4 forbids exactly that). The cast is realised by `enumerateMoves`
     *  (`gre/moves.ts` — the production legality gate: it returns ONLY legal
     *  casts for the seat that holds priority, so mana, timing and legal-target
     *  checks are the real ones) plus `applyMoveInSearch` (`gre/search.ts` — the
     *  exact application the search itself replays a cast with). No purchase in
     *  that pipeline THROWS (`BladeSetupError`); there is no hand-built fallback.
     *
     *  `by` is the casting seat (defaults to `me`, the active player who holds
     *  priority in a freshly built board). `target` pins WHICH legal target the
     *  cast takes — a seat (`me`/`opp`) for a player target, else a card NAME for
     *  a permanent/spell target — and `x` pins the {X} value (CR 107.3). The step
     *  must resolve to EXACTLY ONE legal cast (interchangeable copies in hand
     *  are one): it throws when the name matches no legal cast, when
     *  `target`/`x` match none, and — rather than guess — when more than one
     *  legal cast still matches (narrow it with `target`/`x`). */
    | {
          kind: "cast";
          card: string;
          by?: BladeSeat;
          target?: BladeSeat | string;
          x?: number;
          /** CR 702.33 — the Kicker ids (`KickerDefinition.id`) the cast pays,
           *  each once; the matching cast pays EXACTLY this set. Omitted, the
           *  kicker axis is unpinned (a kickable card then offers several
           *  casts and the step throws unless `target`/`x` narrow it). Issue
           *  #5496 — the only way to reach a per-Kicker ETB trigger. */
          kickers?: string[];
      }
    /** Declare the active player's attack (CR 508.1) and pass priority forward
     *  until the DEFENDER owes the block declaration — the position a
     *  "block or die" entry (issue #1489) asserts on, which does not exist the
     *  moment the board is built. `cards` restricts the attack to creatures
     *  with those names; omitted, every legal attacker is sent. Runs through
     *  `applyMoveInSearch`, the engine's own move-application chokepoint (see
     *  `combatSetup.ts`), and throws when no creature may legally attack, when
     *  the declaration fails the real restriction checks, or when the position
     *  never reaches an open declare-blockers window.
     *
     *  `haltForDefenderResponse` (issue #2248) stops the walk ONE priority
     *  window earlier — the moment the attack is confirmed and priority first
     *  passes to the DEFENDER, still inside the `DECLARE_ATTACKERS` step
     *  (CR 508.2/509.1c). That is the only window a flash blocker can be cast
     *  INTO this combat: by the time the walk would otherwise reach
     *  `DECLARE_BLOCKERS`, the block turn-based action has already locked the
     *  defender's blockers, and `enumerateMoves` there offers only
     *  `declare-blockers` (`moves.ts`) — no cast. Default (unset/false)
     *  reproduces the exact pre-existing walk-to-`DECLARE_BLOCKERS` behavior
     *  every other entry using this step relies on. */
    | {
          kind: "declare-attackers";
          cards?: string[];
          haltForDefenderResponse?: boolean;
      }
    /** Declare the DEFENDER's blocks (CR 509.1) on a position already walked
     *  to an open `DECLARE_BLOCKERS` window (pair it with `declare-attackers`,
     *  which stops exactly there), leaving the position in the priority round
     *  that follows the block declaration — the window where the ATTACKER
     *  finally knows which of its creatures is blocked and by what, and the
     *  only one in which "my unblocked attacker faces nothing" and "my
     *  attacker is about to die to its blocker" are distinguishable positions
     *  at all (issues #2937 / #2938).
     *
     *  `blocks` pairs blocker NAME to attacker NAME, like every other blade
     *  matcher — never an instance id. Omitted (or empty) declares NO blocks,
     *  which is the position that leaves every attacker unblocked; that is a
     *  real declaration, not a skip, so the defender must actually own a
     *  creature that COULD have blocked, or the engine never opens the window
     *  in the first place and `declare-attackers` throws before this step runs.
     *
     *  Runs through `applyMoveInSearch` (the engine's own chokepoint) and the
     *  real `validateDeclaredBlockers` (CR 509.1a/509.1b restrictions and
     *  requirements), and throws when a name matches no (or more than one)
     *  creature, when the declaration is illegal, or when the position does
     *  not come out the other side with blockers confirmed. */
    | {
          kind: "declare-blockers";
          blocks?: { blocker: string; attacker: string }[];
      }
    /** Queue one ADDITIONAL combat phase (CR 500.8) and walk the position
     *  forward until the turn RE-ENTERS `DECLARE_ATTACKERS` in it — the
     *  second combat, which no `ScenarioSpec` can describe: `extraPhases` is
     *  deliberately not lowered into the spec vocabulary (ADR 0111), and a
     *  hand-seeded second combat would be exactly the "state the engine could
     *  never produce" ADR 0070 §4 forbids.
     *
     *  The grant goes through the REAL primitive (`queueExtraCombat`, the
     *  whole body of `SpellContext.grantExtraCombat`) and the walk through
     *  `applyMoveInSearch`, so the extra combat is entered by the engine's own
     *  `advancePhase` seam. Run it while the position is still inside combat,
     *  before the `END_OF_COMBAT` exit that consumes the queue — typically
     *  right after a `declare-attackers` step.
     *
     *  Throws when the walk cannot make progress: nobody owes an action, a
     *  decision offers more than one non-pass move (give the defender no
     *  blockers, or narrow the position), or the second combat is never
     *  reached.
     *
     *  `haltAfterGrant` stops immediately AFTER the grant, without walking:
     *  the position is then "an extra combat is owed but not yet entered",
     *  which is the window where the difference between a turn whose combat is
     *  over and one whose is not is actually decidable — the shape the
     *  END_OF_COMBAT self-animation carve-out is asserted on. Mirrors
     *  `declare-attackers`' own `haltForDefenderResponse`. */
    | { kind: "extra-combat"; haltAfterGrant?: boolean }
    /** Pass priority as `seat` through the search's own pass machinery
     *  (`applyMoveInSearch` `pass` — the same `passInSearch` the search replays
     *  a pass with). Reaches positions `ScenarioSpec` cannot: after a `cast`,
     *  priority parks on the opponent; a `pass` by them advances the pass cycle
     *  to 2, resolves the stack, and hands priority back to the active player
     *  (CR 117.3b) — the post-resolution window a sorcery-grant board (Channel,
     *  issue #2903) needs to hand the active player their grant-based decision. */
    | { kind: "pass"; seat?: BladeSeat }
    /** Play the named land from a seat's HAND through the real move pipeline
     *  (`enumerateMoves` + `applyMoveInSearch`, the same pair `cast` uses), so
     *  a "when you play a land" trigger (City of Traitors' sacrifice, issue
     *  #8355) ends up on the stack UNRESOLVED with priority still on the
     *  player. Throws when the seat holds no legal play of that name. */
    | { kind: "play-land"; card: string; by?: BladeSeat }
    /** ADR 0026 (issue #1524) — grant a seat persistent knowledge of the top
     *  `count` cards of a library, through the engine's OWN primitive
     *  (`grantKnowledge`, `gre/state.ts` — the exact function the scry /
     *  surveil / Brainstorm submit paths call when the chooser KEEPS a card on
     *  top). It reaches the position a scry-keep leaves behind, which no
     *  `ScenarioSpec` can describe: the spec has no `knownTo` vocabulary at
     *  all, and walking a real scry would mean deciding its `pendingChoice`
     *  inside `setup` — a decision, not a board, and therefore the search's
     *  job rather than the fixture's.
     *
     *  `of` is the library's owner (default `me`), `knower` the seat that is
     *  shown the cards (default: the same seat — a player scrying their own
     *  library; name the other seat for a fateseal). Throws when the library
     *  holds fewer than `count` cards, so a position that silently granted
     *  nothing cannot pass for one that granted something. */
    | {
          kind: "know-library-top";
          count?: number;
          of?: BladeSeat;
          knower?: BladeSeat;
      }
    /** CR 701.20a — `of`'s whole hand was revealed (default `opp`): every
     *  player knows every card in it, through `grantKnowledgeToAll`, the
     *  primitive the `reveal` Op resolves into. The position an earlier
     *  hand-revealing spell (a first Cabal Therapy) leaves behind, without
     *  making that spell's own choices decisions of the fixture. Throws on an
     *  empty hand, which a reveal leaves unknown. */
    | {
          kind: "reveal-hand";
          of?: BladeSeat;
      }
    /** ADR 0026 — the card at `position` of a library (1 = the top, the same
     *  counting as a spec card's `position`) was put there in full view:
     *  everyone knows it and where it is, whatever sits above it. Goes through
     *  `recordPublicLibraryPlacement`, the stamp a public insert ends in; casting
     *  the insert would make its target a decision of the fixture. `of` is the
     *  library's owner (default `me`). Throws on a position the library does
     *  not have. */
    | {
          kind: "witness-library-placement";
          position: number;
          of?: BladeSeat;
      }
    /** CR 603.6a (issue #2707) — fire the "at the beginning of [step]"
     *  triggers of the phase the position is in, through the engine's OWN
     *  collection + placement chokepoint (`collectTriggers` +
     *  `placeTriggersOnStack`, CR 603.2 / 603.3b), leaving them on the stack
     *  UNRESOLVED. The phase-trigger twin of `etb-trigger`, and it opens a
     *  whole class of positions the suite could not reach before: a
     *  `ScenarioSpec` names a phase but only describes a BOARD, and no step
     *  advanced the turn, so no upkeep / draw / end-step trigger — Oath of
     *  Druids, Howling Mine, Braids — could be the decision under test.
     *
     *  `phase` (optional) sets the phase first, so a spec built at
     *  `PRECOMBAT_MAIN` can still ask an upkeep question; omitted, the
     *  position's own phase is used. Pair it with `resolve-top` to reach the
     *  decision the trigger's RESOLUTION opens (Oath's "may reveal"), exactly
     *  as `activate` + `resolve-top` reaches a fetchland's search choice.
     *
     *  Throws when the scan puts nothing on the stack — a position that
     *  silently fired no trigger must not pass for one that fired the trigger
     *  under test. */
    | { kind: "phase-trigger"; phase?: GameState["phase"] }
    /** Play `seat`'s first enumerated move the matcher accepts, through the
     *  search's own applier (`applyMoveInSearch`), then walk the forced
     *  answers to the next decision (`advanceToDecision`): one step of a
     *  Line's walk (`line.ts`), so a Verdict lowered from a Line's later
     *  decision rebuilds the position the Line reached. Throws when `seat`
     *  is not the deciding seat or no enumerated move matches. */
    | { kind: "move"; seat: BladeSeat; move: MoveMatcher };

/**
 * Why a blade entry only passes ABOVE its declared budget (ADR 0070 §2).
 *
 * Each cause names a MISSING PIECE OF BOT KNOWLEDGE, which is the whole point
 * of classifying: "needs more iterations" names a compute shortfall that
 * buying more compute never fixes (linear depth against exponential
 * branching), and is never an accepted verdict.
 */
export type BeyondBudgetCause =
    /** Too many candidate moves at one decision — the right move is in the
     *  set but never gets enough visits. Missing knowledge: move PRIORS. */
    | "branching"
    /** The payoff lands beyond the rollout horizon, so the line scores the
     *  same as the blunder. Missing knowledge: DEPTH to the payoff — bought
     *  with iterations, or removed by a primitive that brings the payoff
     *  within one ply. (The tagline read "VALUATION of the pattern" until
     *  issue #3138; that is what `valuation` means, and registry.ts's own
     *  `horizon` note had already said "depth to the payoff, not a term".)
     *
     *  Usually a compute shortfall a bigger budget clears, so a `horizon`
     *  entry normally carries `passesAt`. The exception is a payoff behind a
     *  LOOP (ADR 0102): activate → trigger → resolve → activate → … ×20 is
     *  ~40 plies of identical moves before the evaluation sees lethal, and no
     *  budget a browser Worker gets walks it — what collapses the loop to one
     *  ply is the CR 732 shortcut Move (PRD #2687), not more iterations. Such
     *  an entry may omit `passesAt`; see `BeyondBudget.passesAt`. */
    | "horizon"
    /** The refutation depends on a card the determinizer only occasionally
     *  deals into the hidden zone. Missing knowledge: an OPPONENT MODEL. */
    | "hidden-information"
    /** A subtree is mis-valued outright — not merely reached too rarely
     *  (`horizon`) but scored WRONG once reached, so more search converges
     *  AWAY from the right move instead of towards it. Missing knowledge:
     *  a correct VALUATION term for the pattern (issue #1518). Unlike the
     *  other three causes, this one has no budget at which it passes — see
     *  `BeyondBudget.passesAt`. */
    | "valuation";

/** A recorded beyond-budget verdict: the entry passes, but only above its
 *  declared (production-range) budget. `stretch` tier only — raising the
 *  budget to turn an entry green is not a legitimate move (ADR 0070 §2). */
export type BeyondBudget = {
    cause: BeyondBudgetCause;
    /** The budget at which it WAS observed to pass, for the record.
     *
     *  Omitting it is honest for exactly two causes. `valuation`: a mis-valued
     *  subtree converges AWAY from the right move as the budget rises, so
     *  there is no budget to record (issue #1518). `horizon` when the payoff
     *  sits behind a LOOP (ADR 0102, issue #3138): the Twin/Exarch entries
     *  measure 0/5 at 400, 1200, 4000 and 12000 iterations — the 2/5 at 4000
     *  is rollout noise, back to 0/5 above it — because ~40 plies of identical
     *  activations separate the position from lethal. `branching` and
     *  `hidden-information` name a genuine compute shortfall that more search
     *  eventually clears, so they must carry the budget that clears it. */
    passesAt?: { iterations: number };
    /** The highest budget actually SWEPT, at which the entry still FAILED.
     *
     *  Mandatory whenever `passesAt` is omitted for any cause but
     *  `valuation` — omitting a passing budget is a claim that none was
     *  found, and a claim needs a search. Without this field the only
     *  evidence would be `note`, which `bladeShardRunner.helper.ts` deliberately asserts
     *  nothing about, so an unmeasured `horizon` entry would sail through
     *  (issue #3138 review). Must exceed `budget.iterations`, exactly as
     *  `passesAt` must. */
    sweptTo?: { iterations: number };
    /** Which piece of bot knowledge is missing — prose, printed verbatim by
     *  the stretch report. */
    note: string;
};

/**
 * One blade scenario. THIS IS THE SHAPE EVERY LATER SCENARIO COPIES — keep
 * new entries to these fields and let the registry stay a flat, readable list.
 */
export type BladeScenario = {
    /** Stable, unique, human-readable id. Shows up in the vitest test name and
     *  in the stretch report, so make it say what the position is about. */
    label: string;
    /** The board, in the exact `ScenarioSpec` vocabulary the Debug panel and
     *  `buildStateFromScenario` already speak (issue #1424). */
    spec: ScenarioSpec;
    /** Optional engine-real steps applied to the built board before the
     *  search starts (issue #1487, ADR 0070 §4). Each step runs through the
     *  real engine and THROWS if it finds no purchase. */
    setup?: BladeSetupStep[];
    /** A loop the bot's seat has ALREADY walked from the position `setup`
     *  leaves (issue #3590). The runner fingerprints that position, applies
     *  these steps through the real engine (the `setup` vocabulary), records
     *  every move the bot's seat made along the way against the position it
     *  made it from, and THROWS unless the walk ends in the very position it
     *  started from — a revisit that is not a loop is an authoring mistake.
     *  The search then runs with that decision history, exactly as a live Bot
     *  that has just been round the loop once does.
     *
     *  Lap ONE usually belongs in `setup`, not here: the first lap turns the
     *  built card into a new object (summoning sick, revealed), so it is the
     *  SECOND lap that returns to a position already occupied. */
    revisit?: BladeSetupStep[];
    /** Why the `revisit` walk does NOT return to the very position it started
     *  from, for a lap the decision history must still stop: one that pays a
     *  cost or leaves its payoff waiting on the stack every time round. With
     *  it the runner checks only that the walk ends in the step it started in
     *  (the history's own scope, `ai/repetition.ts`); without it a walk that
     *  ends anywhere else is an authoring mistake. */
    revisitDrift?: string;
    /** Seat the bot plays. Must be the seat that holds priority in the built
     *  state, or the search returns `null` (nothing owed). */
    bot: BladeSeat;
    /** Decklists the search is allowed to know, per seat (issue #2789).
     *
     *  Card NAMES, like every other field here, so an entry stays readable in
     *  a diff and immune to id churn; the runner resolves them and maps `seat`
     *  to the built state's player id.
     *
     *  Naming the OPPONENT's seat is what turns the imagined opponent from a
     *  hand of placeholders — which resolve to no `CardDefinition` and are
     *  therefore never cast — into one holding cards that decklist still
     *  admits. Because a blade board is built full-information, this also
     *  BLINDS what the search would otherwise read straight out of that hand:
     *  `determinize` re-derives the seat's hidden zones from the decklist, so
     *  the entry asserts what the bot deduces, never what it can see.
     *
     *  Omitted (the default, and every pre-existing entry): every seat is
     *  blind and the run is byte-identical to before this field existed. */
    deckKnowledge?: { seat: BladeSeat; cards: string[] }[];
    /** Iterations ONLY — a `timeMs` budget would make the result depend on the
     *  machine, which defeats the whole point of the suite. */
    budget: { iterations: number };
    /** Seeds to run. Defaults to `[DEFAULT_BLADE_SEED]` (a single seed). Add
     *  more when a position is known to be seed-sensitive — every seed must
     *  satisfy the expectation. */
    seeds?: number[];
    tier: BladeTier;
    /** Recorded when the entry only passes ABOVE `budget` (ADR 0070 §2). The
     *  stretch report prints the cause; the registry-integrity suite rejects
     *  it on a `must` entry, because a `must` entry passes at its declared,
     *  production-range budget by definition. */
    beyondBudget?: BeyondBudget;
    expect: BladeExpectation;
    /** Which wrong the entry means (ADR 0148, issue #4796): `absolute` — wrong
     *  whatever else changes — or `conditional` — wrong NOW, naming the
     *  Discriminant whose change makes it right. Optional on this shape so a
     *  test can build an ad-hoc scenario; MANDATORY on a registry entry
     *  (`RegistryBladeScenario`, issue #4797). A conditional entry no
     *  `pairOf` half completes stays a Test Position (the blade suite still
     *  runs it) but is out of the fit corpus, and the derivation report lists
     *  it as debt (`verdicts/minimalPair.ts`). Never set beside `pairOf`: a
     *  half is classified by its link. */
    classification?: VerdictClassification;
    /** Marks this entry as the right-hand half of a Minimal Pair, by the
     *  anchor's LABEL, replacing the `// PAIRED WITH:` prose (issue #4796). The
     *  anchor must be classified `conditional` with this same Discriminant;
     *  the derivation refuses the pair, and drops this half from the corpus
     *  with a `pair` gap, unless the two positions differ by that Discriminant
     *  only (`verdicts/pairDiff.ts`). */
    pairOf?: { anchor: string; discriminant: Discriminant };
    /** The Audit Theme this position was written for (ADR 0149 §5, issue
     *  #4923), from the closed list in `auditThemes.ts`. Absent on every
     *  pre-audit entry. The registry guard (`auditEntryProblems`) holds an
     *  audit `stretch` entry to a `beyondBudget.cause` and an `issue #N` in
     *  `beyondBudget.note`; a `must` audit entry owes neither. */
    audit?: { theme: AuditTheme };
    /** Optional prose: why this position is a blade, what the bot used to do
     *  wrong, which issue it guards. */
    note?: string;
};

/**
 * A blade REGISTRY entry (issue #4797, ADR 0148): every Test Position says
 * which wrong it means. Either it carries its own `classification` —
 * `absolute`, or `conditional` with the Discriminant whose change makes it
 * right — or it is the right-hand half of a Minimal Pair, classified by its
 * `pairOf` link and never by its own field. An entry with neither does not
 * typecheck: an unclassified Test Position is ambiguous about what it claims,
 * and `BLADE_SCENARIOS` is typed with this shape so the omission reds
 * `check:ts` rather than silently reading as unclassified.
 */
export type RegistryBladeScenario = BladeScenario &
    (
        | { classification: VerdictClassification; pairOf?: undefined }
        | {
              pairOf: { anchor: string; discriminant: Discriminant };
              classification?: undefined;
          }
    );

/**
 * One Bot decision of a Line (ADR 0186 Decision 9): what the Bot must play,
 * then what the opponent plays before the Bot decides again.
 */
export type BladeLineStep = {
    /** The Bot's move here: it must match AT LEAST ONE matcher. */
    expect: MoveMatcher[];
    /** The opponent's moves before the Bot's next decision, in order. Each
     *  is played at the opponent's first decision where an enumerated move
     *  matches it; at every other decision of its the opponent passes. A
     *  reply still unplayed when the Bot decides again is a malformed Line. */
    replies?: MoveMatcher[];
};

/**
 * A LINE (ADR 0186 Decision 9, GLOSSARY "Line"): a starting position and the
 * moves played from it, decision by decision, the opponent's replies
 * included. A Test Position the Bot must carry to its end (`line.ts`), and
 * one Verdict per Bot decision along it (`verdictsFromLines`).
 */
export type BladeLine = {
    label: string;
    spec: ScenarioSpec;
    /** Engine-real steps to the first decision, as on a blade entry. The
     *  built position must be the Bot's decision. */
    setup?: BladeSetupStep[];
    bot: BladeSeat;
    deckKnowledge?: { seat: BladeSeat; cards: string[] }[];
    /** Iterations only, per consult, as every blade entry. */
    budget: { iterations: number };
    seeds?: number[];
    tier: BladeTier;
    /** Why the Bot cannot follow it yet — mandatory on a `stretch` Line,
     *  refused on a `must` one (`lineEntryProblems`). */
    cause?: string;
    /** Every Bot decision of the Line, in order. */
    steps: BladeLineStep[];
    note: string;
};
