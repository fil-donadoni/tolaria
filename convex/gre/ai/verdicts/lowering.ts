// Lowering ONE Bot decision into the thing a Verdict is made of — and, when it
// cannot be lowered, saying WHY in a frozen vocabulary (PRD #3397, ADR 0124 §1).
//
// This is the pure core `src/lib/ai/verdict-quiz.ts` was written as. It moved
// here for two reasons, and the second is the load-bearing one:
//
//  1. the browser is not the only caller any more — the lowering sweep
//     (issue #3461) runs it at every decision of a headless self-play game, to
//     MEASURE which refusals actually fire instead of sampling whichever one a
//     tester happened to screenshot;
//  2. a second caller is how a second vocabulary gets invented. The refusal
//     kinds below are a frozen union, not free prose, derived from ONE array so
//     a new refusal cannot be declared without also being countable. Today the
//     consumers of the kind are the sweep, which ranks it, and the debug
//     panel, which TITLES a refusal with it (issue #3457) through the table in
//     `src/lib/ai/verdict-quiz.ts` — a vocabulary inherited from here, never a
//     second one invented beside it.
//
// Every failure is returned as DATA. A position that cannot be lowered, a
// rebuild the seat no longer owes a decision on, a pick the rebuilt list does
// not contain: each is a fact about this decision a caller must be able to SEE,
// never a thrown error inside a debug panel or a self-play loop.
//
// WHY THE CANDIDATE LIST IS REBUILT AND NOT READ OFF THE TRACE. A verdict is a
// POSITION AND AN ANSWER: `spec` plus candidates named by the structural move
// key `moveKey` produces. The fit never sees the live game — `evalPairsOf`
// rebuilds the board from the spec, re-enumerates, and matches candidates BY
// KEY. Ids allocated by that rebuild are not the live game's, so a key taken
// from the live decision would resolve against nothing at fit time, far from
// whoever could still say what they meant. So the lowering does here, once,
// exactly what the fit will do later: build through the SAME
// `buildSetupFreeVerdictState`, enumerate through the SAME `candidateMoves`,
// and key the candidates off THAT. What the caller supplies is the one thing
// the rebuild cannot know — which candidate the Bot itself picked — named by
// the move describer's sentence for the LIVE board, which is where the caller
// read it and the only board it is matched against.
//
// WHAT THE TWO BOARDS ARE COMPARED BY (issue #3483). Not the describer. Its
// sentence was called "the only vocabulary they share" and it is not one: it
// names the PLAYER, so every decision targeting a player read "→ Mr bambury
// (P1)" live and "→ Blade P2" on the rebuild, and `different-decision` refused
// a position the spec had captured perfectly. `canonicalMoveKey`
// (`gre/canonicalMoveKey.ts`) is the vocabulary both sides really share —
// relative seat index for a player, definition id for a card instance, nothing
// per-world — and the whole class goes with the name rather than that one
// case. The describer stays what it is: the sentence a human READS.

import {
    COMBAT_DROPPED_PREFIX,
    FACE_DOWN_HOST_DROPPED_PREFIX,
    HIDDEN_IDENTITY_DROPPED_PREFIX,
    formatUncapturedField,
    specFromState,
    type UncapturedField,
} from "../../scenarioBuilder";
import { describeMove } from "../../describeMove";
import { canonicalMoveKey } from "../../canonicalMoveKey";
import { nameSeatsByRole } from "./readerLabel";
import { moveKey, decidingPlayer } from "../../search";
import { seatPlayerId } from "../blade/matcher";
import { buildVerdictPosition, candidateMoves } from "./candidates";
import { stackRebuildMismatch, type SeatOf } from "./stackFingerprint";
import type { ModeCombinationTruncation } from "../../moves";
import type { VerdictCandidate } from "./types";
import type { StackBlocker } from "../../scenarioBuilder";
import type { ScenarioSpec } from "../../../debugScenarioSpec";
import type { GameState } from "../../state";

/** The judged seat, in the spec's own frame. Always `"me"`: the lowering below
 *  names the Bot's seat as `"me"`, which is `ScenarioSpec`'s `players[0]`
 *  convention (`gre/ai/blade/types.ts`). */
export const QUIZ_SEAT = "me" as const;

/**
 * Why a Bot decision could NOT become a Verdict — the frozen union.
 *
 * One member per refusal SITE in {@link lowerDecision}, in the order the sites
 * run. It is a closed vocabulary on purpose: it is what a refusal is TITLED
 * with and what the lowering sweep ranks, so "how often does the stack cost us
 * a verdict?" is a lookup rather than a regex over prose.
 *
 * The ARRAY is the source and the union derives from it, never the reverse. A
 * hand-written `readonly VerdictRefusalKind[]` parallel to a hand-written union
 * constrains each element to be a kind but never requires every kind to be
 * PRESENT — so a ninth member added to the union alone keeps `tsc` green while
 * `LoweringSweepTally` seeds no counter for it and the whole refusals cell
 * becomes `NaN` on the first decision that hits it (PR review).
 *
 * A retired member's NAME is never reused: a historical sweep table counting
 * it would then mean two different things. `stack-not-journalled` is gone
 * with the journal, and its two successors below are new names. `stack-mid-resolution` (an object partway through resolving,
 * CR 608.2) retired once the spec carries the top object's
 * resolution checkpoint, and what it still cannot carry — a choice with no
 * checkpoint behind it, a collected answer the spec cannot place — is a
 * `stack-not-lowerable` blocker named by field (`pendingChoices`,
 * `resolutionStep`, `collectedChoices:<key>`), never a kind of its own.
 *
 *  - `lowering-threw` — `specFromState` refused the position outright, or
 *    lowered it without an object whose real identity the state does not
 *    carry (a face-down object seen from a seat that may not look at it,
 *    CR 406.3 / 708.2 / 708.5 — issue #3554).
 *  - `stack-not-lowerable` — an object the declared stack cannot name: a
 *    trigger, a copy, a mode, a kicker, a drifted ability snapshot, or a
 *    payment still mid-flight (`pendingCast` / `pendingActivation`). The
 *    refusal names the item and the FIELD that blocked it.
 *  - `combat-not-captured` — the lowering lost a combat fact (issue #3458).
 *  - `rebuild-threw` — the spec came back but `buildStateFromScenario` could
 *    not rebuild it.
 *  - `stack-rebuild-mismatch` — every object was named, and the rebuilt stack
 *    is still not the one in play (`stackFingerprint.ts`: seat, name, kind,
 *    targets and `x`).
 *  - `no-decision-owed` — the rebuilt position owes the judged seat nothing.
 *  - `single-candidate` — one legal move, so a verdict would state no
 *    preference (`collectVerdictReport`'s UNCONSTRAINING).
 *  - `different-decision` — the rebuilt candidate list is not the live one.
 *  - `truncated-window` — the two lists differ AND an enumeration window was
 *    cut on either board (`ModeCombinationTruncation`): the refusal names the
 *    cut card and mode combination rather than claiming the rebuild lost a
 *    fact, because a cap can differ where the board was captured perfectly.
 *  - `pick-not-offered` — the move that was played is not among the candidates:
 *    the LIVE position never offered it (the live site), or the rebuild does
 *    not (the invariant assertion behind the list comparison).
 *  - `state-not-captured` — the position carries a field whose Lowering
 *    Disposition is `inexpressible` (ADR 0189, `gre/loweringDispositions.ts`).
 *    Appended last to keep the array's history; its site runs after the
 *    face-down checks and before the rebuild, since the cause is known without
 *    rebuilding anything.
 */
export const VERDICT_REFUSAL_KINDS = [
    "lowering-threw",
    "stack-not-lowerable",
    "combat-not-captured",
    "rebuild-threw",
    "stack-rebuild-mismatch",
    "no-decision-owed",
    "single-candidate",
    "different-decision",
    "truncated-window",
    "pick-not-offered",
    "state-not-captured",
] as const;

export type VerdictRefusalKind = (typeof VERDICT_REFUSAL_KINDS)[number];

/** One decision, lowered. */
export type LoweredDecision = {
    /** The position, lowered from the board the search ran on — the LIVE
     *  board, stack included (`spec.stack`, ADR 0127). */
    spec: ScenarioSpec;
    /** The candidates as the REBUILT position offers them, in enumeration
     *  order — the list the fit will re-derive, so an index here means the same
     *  move there. */
    candidates: VerdictCandidate[];
    /** Which of them the Bot played. Always known: a rebuild that does not
     *  offer the Bot's own move is refused, not returned. */
    botPickIndex: number;
    /** Everything the lowering could not carry (`specFromState`'s own report,
     *  plus any hidden-identity note): a mid-flight payment, an instance-keyed
     *  restricted-mana permission (CR 106.6), … A verdict given on a position
     *  missing one of those is a judgement about a DIFFERENT board, so this is
     *  surfaced, never buried. */
    dropped: string[];
};

/** How `lowerDecision` treats a field it cannot carry. */
export type LoweringOptions = {
    /** Off by default, and off everywhere a Verdict is minted: an
     *  `inexpressible` field (ADR 0189) is then dropped as a note prefixed
     *  `UNCAPTURED_NOTE_PREFIX` instead of refused — the standard positions
     *  were lowered under before PR #12301. One measurement reads with it on:
     *  the paired Playbook round (issue #12396), which judges moved decisions
     *  while PRD issue #11509 maps the fields, and lists every such note in
     *  the owner's file. */
    uncapturedAsNotes?: boolean;
};

/** The note an `uncapturedAsNotes` lowering drops a field as. */
export const UNCAPTURED_NOTE_PREFIX = "not captured (ADR 0189): ";

export type LoweringOutcome =
    | { ok: true; lowered: LoweredDecision }
    | {
          ok: false;
          kind: VerdictRefusalKind;
          /** The sentence a human reads, and ONLY that sentence: what the
           *  lowering dropped belongs to `dropped` below, never folded into
           *  the middle of it. Two sites used to append a semicolon-joined
           *  `(not captured: …)` run-on twenty entries long, which is what the
           *  refusal panel then had to render as one flat red paragraph
           *  (issue #3457). The KIND is what a report counts. */
          error: string;
          /** What the lowering had managed to drop before it refused — empty
           *  for the refusals that fire before `specFromState` ever runs. */
          dropped: string[];
          /** On a `stack-not-lowerable` refusal, the facts that blocked the
           *  declared stack, as the error names them — so a census counts the
           *  blocking FIELD without parsing the sentence (issue #12173). */
          blockers?: StackBlocker[];
          /** The position as lowered, on every refusal raised after
           *  `specFromState` ran; absent before it. The live board at that
           *  `seq` is overwritten in place, so this is the only copy a later
           *  session can rebuild the refused position from. */
          spec?: ScenarioSpec;
      };

/**
 * The objects that are ON THEIR WAY to the stack but not on it — refused as
 * `stack-not-lowerable`, because each one is exactly what the declared stack
 * cannot name yet, and a rebuild without it is a position with the spell,
 * ability or trigger simply gone. Reported in the blocker vocabulary so the
 * sweep counts them beside the item fields.
 *
 * Two shapes: a payment still mid-flight that puts an object on the stack once
 * it finishes (CR 601.2 / 602.2), and — since issue #3516 — a batch of
 * simultaneous triggers parked off-stack while their controller orders them
 * (CR 603.3b, `placeTriggersOnStack`). The batch is deliberately a REFUSAL and
 * not a `dropped` note: the spec declares a stack, never a pending ordering,
 * so a note would let the rebuild come back with those triggers missing while
 * the candidate list looked unchanged.
 */
export function offStackObjectBlockers(position: GameState): StackBlocker[] {
    const out: StackBlocker[] = [];
    if (position.pendingCast) {
        out.push({ item: "a spell being cast", field: "pendingCast" });
    }
    if (position.pendingActivation) {
        out.push({
            item: "an ability being activated",
            field: "pendingActivation",
        });
    }
    if (
        position.pendingTriggerBatch &&
        position.pendingTriggerBatch.length > 0
    ) {
        out.push({
            item: `${position.pendingTriggerBatch.length} trigger(s) awaiting CR 603.3b ordering`,
            field: "pendingTriggerBatch",
        });
    }
    return out;
}

/** `opp Impulse spell: triggerEvent` — how a refusal names what blocked it. */
export function formatStackBlocker(blocker: StackBlocker): string {
    return `${blocker.item}: ${blocker.field}`;
}

/**
 * Lower one Bot decision into a verdict-shaped record, or say why it cannot be
 * one. Pure — no mutation of `position`.
 *
 * `chosenDescription` is `describeMove`'s sentence for the move the Bot played
 * on the LIVE position (the DecisionTrace's `chosen` in the browser, the
 * describer's own output in a headless run).
 */
export function lowerDecision(
    position: GameState,
    botId: string,
    chosenDescription: string,
    options: LoweringOptions = {}
): LoweringOutcome {
    // Which seat a live player id is, in the spec's own frame: `specFromState`
    // is called with `mySeatId: botId`, so the Bot is `players[0]` = `"me"` in
    // everything built from the result.
    const liveSeatOf: SeatOf = (playerId) =>
        playerId === botId
            ? "me"
            : position.players.some((p) => p.id === playerId)
              ? "opp"
              : null;
    // A decision taken with priority on the OPPONENT's turn used to refuse here
    // (`opponent-turn`): `ScenarioSpec` had no field for the turn holder, so
    // the rebuild always made the judged seat active and came back offering the
    // sorcery-speed moves the Bot did not have (CR 307.1) — while `pass`
    // existed in both lists, so the pick still resolved and nothing downstream
    // would have noticed the answer was to another question. That refusal took
    // out the entire class PRD #3397 exists for: holding up removal, a combat
    // trick, declining to act under an attack.
    //
    // Issue #3454 gave the spec `activePlayer` / `priority` / `passCount`, and
    // `specFromState` lowers all three — so the lowering CARRIES the fact
    // instead of dropping it, and the site is gone rather than relaxed.
    // Nothing replaces it on purpose: the `different-decision` check below is
    // what proves the lowering worked, comparing the rebuilt candidate list
    // against the live one move for move. A turn holder that failed to survive
    // shows up there as sorcery-speed moves the live list never had.

    // CR 608.2 (issue #5525) — an object PARTWAY through resolving used to be
    // its own structural refusal here, before the lowering ran. The spec now
    // carries the top object's resolution checkpoint (`spec.stack[].
    // resolution`) and the rebuild resumes it, so a decision answering a
    // Pending Choice lowers like any other; what the checkpoint vocabulary
    // cannot carry comes back as a stack blocker and refuses below by field.

    // The hidden half of the board has no identity to lower: a projected
    // client state gives a non-viewer's hand as `null` per card and the adapter
    // rebuilds it as opaque placeholders (`PLACEHOLDER_CARD_ID`). Issue #3452
    // moved that fact INTO the spec — `specFromState` counts them into
    // `hiddenHand` and the rebuild seeds the same shape back — so this site no
    // longer strips anything and the hand the verdict is judged on is the SIZE
    // it was in play, which the evaluation's `hand` term reads. There is one
    // path, not two: nothing pre-filters the position here.
    let spec: ScenarioSpec;
    let dropped: string[];
    let stackBlockers: StackBlocker[];
    let notCaptured: UncapturedField[];
    try {
        const lowered = specFromState(position, { mySeatId: botId });
        spec = lowered.spec;
        dropped = lowered.dropped;
        stackBlockers = lowered.stackBlockers;
        notCaptured = lowered.notCaptured;
    } catch (error) {
        return {
            ok: false,
            kind: "lowering-threw",
            dropped: [],
            error: `this position could not be lowered into a scenario: ${message(error)}`,
        };
    }

    // CR 405.1 (issue #3514, ADR 0127) — the stack is lowered as DECLARED
    // objects, and `specFromState` withholds the whole of it when any one
    // object carries a fact the spec cannot name. Rebuilding anyway would be
    // the same board with the spell simply gone, which can leave the candidate
    // list IDENTICAL (pass, and whatever the Bot could do anyway) while the
    // position is materially different — the Bolt that was about to kill a
    // creature never happened. So it is a refusal, and it names every item and
    // field that blocked it: which field costs the most verdicts is what
    // decides the next slice (#3516 is the trigger one).
    const blockers = stackBlockers.concat(offStackObjectBlockers(position));
    if (blockers.length > 0) {
        return {
            ok: false,
            kind: "stack-not-lowerable",
            dropped,
            blockers,
            spec,
            error: `the stack could not be declared in the scenario — ${blockers
                .map(formatStackBlocker)
                .join("; ")}`,
        };
    }

    // CR 508.1 / 509.1 (issue #3458 review) — a combat fact the spec could not
    // carry is a REFUSAL, not a note. The `different-decision` check below is
    // what catches a lowering that lost something, and combat is the one area
    // where it is systematically blind: an attack redirected at a planeswalker
    // (CR 508.1b) admits exactly the same blocks as an attack on the face
    // (CR 509.1a), and two same-named creatures render as the same
    // `describeMove` sentence — so the two lists match move for move while the
    // board differs. The same argument the stack site above makes, applied
    // where it is just as true. Before issue #3458 every one of these
    // positions was refused anyway (the spec had no combat at all), so this
    // keeps a wrong-board verdict from being the thing that widening bought.
    const combatLost = dropped.filter((note) =>
        note.startsWith(COMBAT_DROPPED_PREFIX)
    );
    if (combatLost.length > 0) {
        return {
            ok: false,
            kind: "combat-not-captured",
            dropped,
            spec,
            error: `this decision's combat did not survive the lowering (${combatLost.length} fact(s)) — the rebuilt board is a different combat, and a candidate list can match move for move while it is`,
        };
    }

    // CR 406.3 / 708.2 / 708.5 (issue #3554) — an object the lowering could not NAME
    // is a refusal, not a note. The one shipped case is a face-down object
    // seen from a seat that may not look at it (an opponent's hideaway card in
    // exile, an opponent's morph): the state holds only the face-down
    // sentinel, which is registered by id and not by name. Placing it under
    // the sentinel's display name used to hand the builder a spec it threw on
    // (`rebuild-threw`, "Card not found by name: Face-down creature"), and
    // leaving it out would judge a board missing a card. Titled
    // `lowering-threw` because that is where the cause is: the lowering.
    const unnamed = dropped
        .filter((note) => note.startsWith(HIDDEN_IDENTITY_DROPPED_PREFIX))
        .map((note) =>
            note
                .slice(HIDDEN_IDENTITY_DROPPED_PREFIX.length)
                .split(" — ")[0]
                .trim()
        );
    if (unnamed.length > 0) {
        return {
            ok: false,
            kind: "lowering-threw",
            dropped,
            spec,
            error: `this position holds ${unnamed.join(", ")} whose real identity the lowered state does not carry (CR 406.3 / 708.2 / 708.5), so no scenario spec can place it`,
        };
    }

    // CR 708.2 (issue #3554) — the same argument for an attachment whose host
    // is face down and carries no spec handle (CR 708.6): a face-down token,
    // or one whose identity the state does not carry. The spec can name the
    // Aura but not the permanent it enchants, so the rebuild puts it on the
    // battlefield unattached. The candidate list usually survives that, which
    // is exactly why it is refused here instead of left to
    // `different-decision`. A face-down host the lowering places has a handle
    // and is never refused here.
    const unattached = dropped
        .filter((note) => note.startsWith(FACE_DOWN_HOST_DROPPED_PREFIX))
        .map((note) =>
            note
                .slice(FACE_DOWN_HOST_DROPPED_PREFIX.length)
                .split(" is attached")[0]
                .trim()
        );
    if (unattached.length > 0) {
        return {
            ok: false,
            kind: "lowering-threw",
            dropped,
            spec,
            error: `${unattached.join(", ")} is attached to a face-down permanent the scenario spec cannot reference (CR 708.2), so the rebuilt board would lose the attachment`,
        };
    }

    // ADR 0189 — a field the spec cannot carry is a REFUSAL, never a note to
    // judge past. The candidate comparison below is blind to exactly the
    // dangerous case: a fact that changes what a move DOES without changing
    // which moves are legal (a Fog this turn leaves every attack legal, and the
    // rebuild without it is a board where the damage lands). The cause is
    // known without rebuilding, so it is checked first.
    if (notCaptured.length > 0 && options.uncapturedAsNotes) {
        dropped = [
            ...dropped,
            ...notCaptured.map(
                (f) => `${UNCAPTURED_NOTE_PREFIX}${formatUncapturedField(f)}`
            ),
        ];
    } else if (notCaptured.length > 0) {
        return {
            ok: false,
            kind: "state-not-captured",
            dropped,
            spec,
            error: `this position carries state the scenario spec cannot express — ${notCaptured
                .map(formatUncapturedField)
                .join(", ")}`,
        };
    }

    let rebuilt: GameState;
    try {
        rebuilt = buildVerdictPosition(spec);
    } catch (error) {
        // A declared stack the BUILDER could not place (a target `nth` it
        // cannot find, a stack reference it refuses) is the declarative path
        // going wrong — the fault `stack-rebuild-mismatch` exists to surface —
        // not an unloadable board. Told apart by construction, not by parsing
        // the message: the same spec with its stack withheld either rebuilds
        // (the stack was the fault) or throws too (the board was).
        const stackFault =
            (spec.stack?.length ?? 0) > 0 && rebuildsWithoutStack(spec);
        return {
            ok: false,
            kind: stackFault ? "stack-rebuild-mismatch" : "rebuild-threw",
            dropped,
            spec,
            error: stackFault
                ? `the declared stack could not be placed on the rebuilt board: ${message(error)}`
                : `the lowered position could not be rebuilt: ${message(error)}`,
        };
    }

    const seatId = seatPlayerId(rebuilt, QUIZ_SEAT);

    // Did the rebuild reproduce the STACK? `different-decision` below compares
    // candidate LISTS, and a candidate list is exactly what a wrong stack can
    // leave unchanged: a Bolt pointed at the undamaged of two same-named Bears
    // adds no move and removes none. The comparison reads what the lowering
    // did NOT write — the observable facts of each target (`stackFingerprint.ts`)
    // — so it cannot pass by construction. It fails CLOSED, like every other
    // check here, and runs on every decision: an empty stack against an empty
    // rebuild agrees trivially, and a stack the rebuild invented does not.
    const rebuiltSeatOf: SeatOf = (playerId) =>
        playerId === seatId
            ? QUIZ_SEAT
            : rebuilt.players.some((p) => p.id === playerId)
              ? "opp"
              : null;
    const stackDiffers = stackRebuildMismatch(
        position,
        liveSeatOf,
        rebuilt,
        rebuiltSeatOf
    );
    if (stackDiffers !== null) {
        return {
            ok: false,
            kind: "stack-rebuild-mismatch",
            dropped,
            spec,
            error: `the declared stack rebuilt a different stack: ${stackDiffers}`,
        };
    }
    if (decidingPlayer(rebuilt) !== seatId) {
        // The same check `evalPairsOf` runs before it builds a pair. Caught
        // here it is a sentence in the panel; caught there it is a verdict in
        // git that never meant anything.
        return {
            ok: false,
            kind: "no-decision-owed",
            dropped,
            spec,
            error: 'the rebuilt position owes the Bot no decision — what it was deciding did not survive the lowering (see the "not captured" notes for what it lost)',
        };
    }

    const rebuiltCuts: ModeCombinationTruncation[] = [];
    const moves = candidateMoves(rebuilt, seatId, {
        onTruncated: (cut) => rebuiltCuts.push(cut),
    });
    if (moves.length < 2) {
        // A one-candidate list is what `collectVerdictReport` calls
        // UNCONSTRAINING: every decider takes the only legal line, so the
        // judgement states no preference and the fit can build no pair from it.
        // The mutation would accept it and the corpus would carry a row that
        // means nothing.
        return {
            ok: false,
            kind: "single-candidate",
            dropped,
            spec,
            error: "the rebuilt position offers only one move — a verdict there would state no preference",
        };
    }

    // The sentences a tester reads are taken off the REBUILT board, whose seats
    // carry the blade harness's own names ("Blade P1" / "Blade P2") — so a
    // candidate rendered as "activate Seal of Fire → Blade P1" in the panel,
    // which is not a player anybody at that table is called (issue #3483). The
    // live nicknames must NOT be propagated here: the quiz's candidate keys
    // have to resolve when `evalPairsOf` re-enumerates from the stored spec
    // months later, and a spec carries no names. So the seats are named by
    // their ROLE instead, in the same relative frame `canonicalMoveKey`
    // compares in. Cosmetic and local, and placed exactly here — after every
    // check above, none of which reads a player name, and before the only
    // describer calls on `rebuilt`.
    nameSeatsByRole(rebuilt, seatId, "the Bot");

    const candidates: VerdictCandidate[] = moves.map((move) => ({
        // The STORED key stays `moveKey` (issue #3400) and this slice does not
        // touch it: a verdict's candidates are found again by re-enumerating
        // the SAME rebuild from the SAME spec, where the ids reproduce, so the
        // structural key is the right handle there — and changing it would
        // strand every verdict already in the corpus. The canonical key below
        // answers a different question (the same move across TWO builds) and
        // is never stored.
        key: moveKey(move),
        description: describeMove(move, rebuilt),
    }));

    // THE decision, or a different one? Everything above checks the rebuild
    // against itself; this checks it against the board the Bot actually
    // searched. Compared by CANONICAL KEY (see this file's header): the ids
    // underneath differ by construction and the describer's sentence is not
    // invariant either, so the comparison runs in the one vocabulary both
    // builds can produce. A mismatch means the lowering lost something the
    // decision depended on, whatever `dropped[]` did or did not manage to name.
    const liveCuts: ModeCombinationTruncation[] = [];
    const liveCandidates = candidateMoves(position, botId, {
        onTruncated: (cut) => liveCuts.push(cut),
    }).map((move) => ({
        key: canonicalMoveKey(move, position, botId),
        description: describeMove(move, position),
    }));
    const rebuiltCandidates = moves.map((move, index) => ({
        key: canonicalMoveKey(move, rebuilt, seatId),
        description: candidates[index].description,
    }));
    const difference = candidateSetsDiffer(liveCandidates, rebuiltCandidates);
    if (difference !== null && liveCuts.length + rebuiltCuts.length > 0) {
        // A capped window keeps its representatives in the frame both builds
        // share (`modeCombinationLedger`), so a cut alone no longer differs.
        // When the lists differ anyway, the cut is the first suspect and the
        // sentence names it: "the rebuild offers a different decision" would
        // send the reader hunting a lowering gap on a board that may have been
        // captured perfectly.
        return {
            ok: false,
            kind: "truncated-window",
            dropped,
            spec,
            error: `the candidate lists differ where an enumeration window was cut — ${describeCuts(liveCuts, rebuiltCuts)} (${difference}) — this one cannot be captured as a scenario`,
        };
    }
    if (difference !== null) {
        return {
            ok: false,
            kind: "different-decision",
            dropped,
            spec,
            error: `the rebuilt position offers a different decision (${difference}) — this one cannot be captured as a scenario`,
        };
    }

    // The Bot's pick. Two hops, each in the vocabulary that is valid for it:
    // the caller's sentence is matched against the LIVE list, where the
    // describer produced it and where it is exact, and the move it names is
    // then carried to the rebuilt list by canonical key. `find` / `findIndex`
    // take the first match: two candidates can key identically only when they
    // are the same play on interchangeable cards, in which case either one
    // names the move that was made (the describer's own limit, unchanged).
    const played = liveCandidates.find(
        (candidate) => candidate.description === chosenDescription
    );
    if (played === undefined) {
        // The caller named a move the LIVE position never offered, so this is
        // not that decision. Judging the list anyway would file an answer about
        // a DIFFERENT position under the Bot's name — the one failure of this
        // whole flow that nothing downstream could ever detect, because the
        // verdict it produces rebuilds and enumerates perfectly.
        return {
            ok: false,
            kind: "pick-not-offered",
            dropped,
            spec,
            error: `the Bot played "${chosenDescription}", which is not one of the moves the live position offered — this decision cannot be captured as a scenario`,
        };
    }
    const botPickIndex = rebuiltCandidates.findIndex(
        (candidate) => candidate.key === played.key
    );
    if (botPickIndex === -1) {
        // UNREACHABLE while `candidateSetsDiffer` above returns null: it has
        // already established that the two key multisets are equal, so a key
        // found in the live list is in the rebuilt one. Kept as the assertion
        // that says so, not as a second live failure mode — because the
        // alternative is returning `botPickIndex: -1`, a verdict whose Bot pick
        // points at no candidate, which is precisely the silently-undetectable
        // record this whole function exists to refuse (PR review).
        return {
            ok: false,
            kind: "pick-not-offered",
            dropped,
            spec,
            error: `the Bot played "${chosenDescription}", which the rebuilt position does not offer — this decision cannot be captured as a scenario`,
        };
    }

    return {
        ok: true,
        lowered: {
            spec,
            candidates,
            botPickIndex,
            dropped,
        },
    };
}

/** The cut windows of both boards, one clause per distinct card + mode
 *  combination: `Kozilek's Command [spawn+exile-graveyards] kept 10, cut 2 in
 *  play / kept 10, cut 2 on the rebuild`. A side that cut nothing there says
 *  so, which is itself the clue. */
export function describeCuts(
    live: ModeCombinationTruncation[],
    rebuilt: ModeCombinationTruncation[]
): string {
    const label = (cut: ModeCombinationTruncation) =>
        `${cut.cardName}${cut.abilityId ? ` (${cut.abilityId})` : ""} [${cut.chosenModeIds.join("+")}]`;
    const side = (cut: ModeCombinationTruncation | undefined, where: string) =>
        cut
            ? `kept ${cut.emitted}, cut ${cut.dropped} ${where}`
            : `not cut ${where}`;
    const labels = [...new Set(live.concat(rebuilt).map(label))];
    return labels
        .map((name) => {
            const inPlay = live.find((cut) => label(cut) === name);
            const onRebuild = rebuilt.find((cut) => label(cut) === name);
            return `${name} ${side(inPlay, "in play")} / ${side(onRebuild, "on the rebuild")}`;
        })
        .join("; ");
}

function rebuildsWithoutStack(spec: ScenarioSpec): boolean {
    try {
        // CR 603.3d — the announcement is raised on the stack, so it goes
        // with it.
        buildVerdictPosition({
            ...spec,
            stack: undefined,
            triggerTargetAnnouncement: undefined,
        });
        return true;
    } catch {
        return false;
    }
}

function message(error: unknown): string {
    return error instanceof Error ? error.message : `${error}`;
}

/** One candidate, as this guard handles them: the canonical key it is MATCHED
 *  by and the describer's sentence it is REPORTED by. The two are deliberately
 *  different jobs — the whole of issue #3483 was one function doing both. */
export type ComparedCandidate = { key: string; description: string };

/**
 * Whether the live decision and the rebuilt one name the same set of moves —
 * `null` when they agree, else ONE sentence naming how they differ.
 *
 * Matching is by CANONICAL KEY, which is what makes the comparison meaningful
 * across two builds of the same position. REPORTING is by the describer's
 * sentence, because a JSON key is not something a reader can act on — and each
 * side reports in the vocabulary of the board it came from.
 *
 * Exported as the guard's own seam: "the rebuild is missing a move" and "the
 * rebuild offers an extra one" are the two failures that MUST still be
 * refused, and pinning them here names the mechanism instead of hunting a
 * position that happens to produce one.
 */
export function candidateSetsDiffer(
    live: ComparedCandidate[],
    rebuilt: ComparedCandidate[]
): string | null {
    const liveKeys = live.map((candidate) => candidate.key).sort();
    const rebuiltKeys = rebuilt.map((candidate) => candidate.key).sort();
    if (
        liveKeys.length === rebuiltKeys.length &&
        liveKeys.every((key, i) => key === rebuiltKeys[i])
    ) {
        return null;
    }
    const inRebuild = new Set(rebuiltKeys);
    const inLive = new Set(liveKeys);
    const missing = live.find((candidate) => !inRebuild.has(candidate.key));
    const extra = rebuilt.find((candidate) => !inLive.has(candidate.key));
    const parts: string[] = [];
    if (missing) {
        parts.push(
            `the Bot had "${missing.description}" and the rebuild does not`
        );
    }
    if (extra) {
        parts.push(
            `the rebuild offers "${extra.description}" and the Bot did not`
        );
    }
    if (parts.length === 0) {
        // Same keys on both sides but not the same MULTIPLICITY — a
        // duplicate-bearing list, which the set difference above cannot name.
        // Name the first move whose count differs (issue #9965): a bare total
        // tells the reader nothing about WHICH play the two boards disagree on.
        const liveCount = countByKey(live);
        const rebuiltCount = countByKey(rebuilt);
        const uneven = live.find(
            (candidate) =>
                liveCount.get(candidate.key) !== rebuiltCount.get(candidate.key)
        );
        const named = uneven
            ? `: "${uneven.description}" ${liveCount.get(uneven.key)} time(s) in play against ${rebuiltCount.get(uneven.key) ?? 0} on the rebuild`
            : "";
        parts.push(
            `${live.length} move(s) in play against ${rebuilt.length} on the rebuild${named}`
        );
    }
    return parts.join("; ");
}

function countByKey(list: ComparedCandidate[]): Map<string, number> {
    const counts = new Map<string, number>();
    for (let i = 0; i < list.length; i++) {
        const key = list[i].key;
        counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
}
