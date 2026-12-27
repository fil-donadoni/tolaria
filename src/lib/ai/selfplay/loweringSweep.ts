// The lowering sweep: how many Bot decisions could a Verdict be filed on today,
// and what makes the rest unjudgeable (issue #3461, PRD #3397).
//
// WHY THIS EXISTS. The thirteen spec-widening issues filed before it all came
// from the same method — a tester hit a refusal in a live game, screenshotted
// it, someone read the prose. Six screenshots produced five distinct causes and
// three duplicates: that samples whatever happened to be on the board, and it
// cannot say which gap costs the most verdicts. The gap is mechanically
// enumerable, so this enumerates it.
//
// The one number is **the share of Bot decisions a verdict could be filed on**.
// Everything else here is the breakdown that orders the work:
//
//  * REFUSALS — `lowerDecision`'s frozen `VerdictRefusalKind`, the actual cause
//    of unjudgeability, one per decision;
//  * DROPPED — every `specFromState` message, normalised to its message CLASS
//    rather than its interpolated text, counted by the decisions it touched. A
//    dropped entry is lossiness, not necessarily a refusal: a decision can be
//    judgeable and still have lost the mana pool;
//  * RESIDUE — the KEYS of the three state types the spec does not carry,
//    read from the Lowering Disposition tables (`gre/loweringDispositions.ts`,
//    ADR 0189) rather than a hand-copied list: every `inexpressible` field a
//    decision carries, plus any key no table names (a projected state's
//    unknown extra). A field added tomorrow cannot reach this file without a
//    disposition, and each one it counts is a `state-not-captured` cause.
//
// Determinism is the contract: fixed seeds, fixed `iterations`, never
// wall-clock. The same seeds print the same table, byte for byte.
//
// Not a gate and it holds no gate mutex — the runner is env-gated
// (`loweringSweep.bot.test.ts`, the `bun run selfplay` pattern), so `test:bot`
// collects it and skips it.

import {
    COMBAT_DROPPED_PREFIX,
    specFromState,
    type UncapturedField,
} from "@convex/gre/scenarioBuilder";
import {
    CARD_STATE_ALLOWLIST,
    CARD_STATE_DISPOSITIONS,
    GAME_STATE_ALLOWLIST,
    GAME_STATE_DISPOSITIONS,
    PLAYER_STATE_ALLOWLIST,
    PLAYER_STATE_DISPOSITIONS,
    judgedAnywayKeys,
    uncapturedKeys,
} from "@convex/gre/loweringDispositions";
import {
    lowerDecision,
    offStackObjectBlockers,
    type LoweringOutcome,
    VERDICT_REFUSAL_KINDS,
    type VerdictRefusalKind,
} from "@convex/gre/ai/verdicts/lowering";
import { describeMove } from "@convex/gre/describeMove";
import { createInitialGameState } from "@convex/gre";
import {
    search,
    type GameState,
    type CardInstanceState,
    type PlayerState,
    type StackItem,
} from "@convex/gre";
import { deckIdToPlayerInput } from "./decks";
import { runHeadlessGame, type GameEndReason } from "./playGame";

/** The three state types the residue half walks, in report order. */
export type ResidueScope = "card" | "player" | "game";

/** The zones `specFromState` actually lowers card-by-card. A library is only
 *  ever COUNTED by the lowering, so its instances carry no residue anyone could
 *  act on and scanning them would drown the table in every drawable card. */
const LOWERED_ZONES = [
    "battlefield",
    "hand",
    "graveyard",
    "exile",
] as const satisfies readonly (keyof PlayerState)[];

/** One deck pairing: deck ids (a freeform preset id or a modern preset slug,
 *  `deckIdToPlayerInput`), `deckA` in seat A. */
export type LoweringPairing = {
    deckA: string;
    deckB: string;
};

export type LoweringSweepConfig = {
    /** Played in this order. One pair for a single matchup, or
     *  {@link roundRobinPairings} for every unordered pairing of a deck list. */
    pairings: readonly LoweringPairing[];
    /** Games per pairing. Seeds are `seed + gameIndex`, the SAME seed set for
     *  every pairing, so the whole run is fixed. */
    gamesPerPairing: number;
    seed: number;
    /** ISMCTS budget, in ITERATIONS — never `timeMs`, which would make the
     *  table machine-dependent and the sweep unreproducible. */
    iterations: number;
};

/** Every UNORDERED pairing of `deckIds` (n·(n−1)/2 of them), in list order:
 *  `[a, b, c]` → a–b, a–c, b–c, the earlier deck in seat A. A mirror is not a
 *  pairing, and a repeated id is refused rather than played twice. */
export function roundRobinPairings(
    deckIds: readonly string[]
): LoweringPairing[] {
    const seen = new Set<string>();
    for (const id of deckIds) {
        if (seen.has(id)) {
            throw new Error(`round-robin deck list names "${id}" twice`);
        }
        seen.add(id);
    }
    const pairings: LoweringPairing[] = [];
    for (let i = 0; i < deckIds.length; i++) {
        for (let j = i + 1; j < deckIds.length; j++) {
            pairings.push({ deckA: deckIds[i], deckB: deckIds[j] });
        }
    }
    return pairings;
}

/** One pairing's share of the run — a pairing whose games all hit a harness
 *  guard, or that refuses everything, shows here before it skews a table. */
export type PairingRow = LoweringPairing & {
    games: number;
    decisions: number;
    judgeable: number;
};

/** One row of a ranked table: a cause, and the decisions it touched. */
export type SweepRow = {
    label: string;
    decisions: number;
};

export type LoweringSweepReport = {
    config: LoweringSweepConfig;
    games: number;
    /** How each game ended — a sweep whose games all hit a harness guard is
     *  measuring the guard, not the lowering, so the reason mix is reported. */
    endReasons: Record<string, number>;
    /** Every SEARCHED decision, across all games: one per node where the
     *  harness asked `search` for a move and got one back. Two kinds of node
     *  are therefore NOT in this denominator — a resolution node (discard,
     *  scry, may-pay: driven by `chooseResolution`, never by the search) and a
     *  node where `search` returned null and the harness fell back to the only
     *  enumerated move. The second would have lowered as `single-candidate`,
     *  so excluding it makes the judgeable share read slightly HIGH; it is
     *  excluded anyway because a forced move is not a decision a Verdict could
     *  state a preference about. Mulligan keep/mull nodes ARE included — they
     *  are searched, ~4 per game, and they are why `no-decision-owed` has a
     *  small non-zero floor. */
    decisions: number;
    /** …of which a Verdict could be filed on. THE number. */
    judgeable: number;
    /** One entry per {@link VerdictRefusalKind}, zeros included: a kind that
     *  never fires is a finding, and it disappears if the table only carries
     *  what it saw. */
    refusals: Record<VerdictRefusalKind, number>;
    /** Per pairing, in config order. */
    pairings: PairingRow[];
    /** What is BEHIND each refusal, by decisions that kind refused — for
     *  `state-not-captured` the inexpressible fields (`field (scope)`), for
     *  every other kind its non-field cause by message class
     *  ({@link refusalCauses}). Kinds that never fired carry `[]`. */
    refusalCauses: Record<VerdictRefusalKind, SweepRow[]>;
    /** The `state-not-captured` fields rolled up into field FAMILIES by
     *  mechanic ({@link fieldFamily}), by decisions refused; each family's
     *  fields ranked under it. */
    notCapturedFamilies: FamilyRow[];
    /** `specFromState` message classes, by decisions touched. */
    dropped: SweepRow[];
    /** Decisions taken with a NON-EMPTY stack — the denominator of the two
     *  tables below, and the population `stack-not-empty` refuses (issue
     *  #3456). Not a share of `decisions`: the question those tables answer is
     *  "of the decisions a stack costs us, what is ON the stack", so a row
     *  reading 60% means 60% of the refused class, not of the corpus. */
    stackDecisions: number;
    /** What the stack HOLDS, by decisions touched. */
    stackObjects: SweepRow[];
    /** Cast-commit / live-only keys those objects carry that no card allowlist
     *  covers — what a declarative `stack:` spec field would have to express,
     *  derived rather than listed. */
    stackPayload: SweepRow[];
    /** Decisions with a non-empty stack OR a blocker (a payment mid-flight
     *  blocks with an empty stack) — the denominator of the two rows below,
     *  so a mid-flight blocker can never push a share past 100%. */
    stackBlockerDecisions: number;
    /** What WITHHELD the declared stack (issue #3514), by the FIELD that
     *  blocked it (`StackBlocker.field`), by decisions touched. Where
     *  `stackPayload` lists every non-card key an object carries, this is only
     *  what the spec genuinely cannot say — the residue that decides the next
     *  slice. */
    stackBlockers: SweepRow[];
    /** …of those decisions, how many had at least one TRIGGER field among
     *  their blockers — the share the trigger slice (issue #3516) would free,
     *  if nothing else blocked them too. */
    stackTriggerBlocked: number;
    /** Non-allowlisted state keys, by decisions touched, per scope. */
    residue: Record<ResidueScope, SweepRow[]>;
};

/** One field family and the fields under it, by decisions touched. */
export type FamilyRow = SweepRow & { fields: SweepRow[] };

/** What one decision contributed — the unit the sweep accumulates, exposed so
 *  it can be tested without running a game. */
export type DecisionObservation = {
    /** `null` when the decision is judgeable. */
    refusal: VerdictRefusalKind | null;
    /** What is behind the refusal, deduplicated ({@link refusalCauses}) —
     *  empty when the decision is judgeable. */
    refusalCauses: string[];
    /** Message CLASSES, deduplicated: a decision that drops four cards' worth
     *  of the same residue shape is ONE decision the class made lossy, not
     *  four, or a wide board would outvote a systematic gap. */
    droppedClasses: string[];
    /** Residue keys, deduplicated per scope, same reasoning. */
    residue: Record<ResidueScope, string[]>;
    /** `null` when the stack was empty. Otherwise what it held, deduplicated:
     *  one label per object CLASS plus one for the depth (issue #3456). */
    stack: string[] | null;
    /** Keys the stack's objects carry that {@link CARD_STATE_ALLOWLIST} does
     *  not — empty list when the stack was empty. */
    stackPayload: string[];
    /** The FIELDS that withheld the declared stack, deduplicated — empty when
     *  the stack was declared whole (or was empty). */
    stackBlockers: string[];
};

/** Whether a blocking field belongs to a TRIGGERED ability on the stack
 *  (`triggerEvent`, `triggerSourceId`, `triggeredAbilityId`,
 *  `delayedTriggerId`, `reflexiveTrigger`) — derived by name, so a trigger
 *  marker added tomorrow counts without editing this. */
export function isTriggerBlocker(field: string): boolean {
    return /trigger/i.test(field);
}

/** The class a `dropped[]` message belongs to: the message with every
 *  interpolation masked.
 *
 *  Deliberately GENERIC — a mask per interpolation SHAPE, never a table of the
 *  37 message texts, which would be a hand-copied list that rots the next time
 *  someone adds a `dropped.push`. A new message classifies itself the first
 *  time it fires, which is exactly what the drift alarm needs.
 *
 *  Order matters: quotes first (a quoted phase name must not survive into the
 *  paren mask), the card-label prefix while its own parentheses are still
 *  there, then parentheses, then the numeric shapes.
 *
 *  ONE site deliberately splits: the `priority:` message interpolates a whole
 *  CLAUSE ("held by the active player, with a pass already banked" vs "held by
 *  the non-active player"), and those are two different facts about the
 *  position, not two renderings of one. They stay two rows. */
export function droppedMessageClass(message: string): string {
    let out = message.replace(/"[^"]*"/g, '"…"');
    // `Grizzly Bears (opp, graveyard): …` — the per-card prefix `lowerCard`
    // builds. Masked whole: the card NAME is the single most interpolated
    // token in the whole report and says nothing about the class.
    const card =
        /^.+? \((?:me|opp)(?:, (?:battlefield|hand|graveyard|exile))?\): /;
    // `Short Sword (opp), Ashiok, Dream Render (opp) is attached to …` — a
    // sentence OPENING on a comma-separated list of card labels (the
    // face-down-host refusal names every Equipment it lost). Masked whole, for
    // the reason above: one cause is one row, whichever cards and however
    // many. A label starts upper case, so an English opening ("hidden
    // identity: a face-down permanent (me)") is never caught; a name's own comma is.
    const label = String.raw`[A-Z][^()]*? \((?:me|opp)(?:, (?:battlefield|hand|graveyard|exile))?\)`;
    const cardList = new RegExp(`^${label}(?:, ${label})* `);
    if (card.test(out)) {
        out = out.replace(card, "<card>: ");
    } else if (cardList.test(out)) {
        out = out.replace(cardList, "<cards> ");
    } else {
        out = out.replace(/^(me|opp)\b/, "<seat>");
    }
    // Innermost-out, so nested parentheses collapse to one mask.
    let previous: string;
    do {
        previous = out;
        out = out.replace(/\([^()]*\)/g, "(…)");
    } while (out !== previous);
    // A slash-joined field list (`reportCharacteristicDrift`'s
    // `drifted.join("/")`) — one site that would otherwise rank as up to
    // fifteen separate causes, one per subset of the characteristics that
    // drifted.
    out = out.replace(/\b\w+(?:\/\w+)+\b/g, "<fields>");
    // Engine constants (phase names, …) — `A_B` shaped, so no English word can
    // be caught by accident.
    out = out.replace(/\b[A-Z]+(?:_[A-Z]+)+\b/g, "<CONST>");
    // A floating mana pool prints as its own contents (`2R 1G`), which would
    // otherwise be one class per colour combination. Kept after issue #3460
    // lowered the pool and retired that message: the normaliser is what makes
    // the sweep's PRE-#3460 numbers (PR #3465's report on PRD #3397) comparable
    // with today's, and no run can tell the two corpora apart without it.
    out = out.replace(/(?:\b\d+[WUBRGC]\b\s*)+/g, "<mana> ");
    // `continuousEffects: layer 7c pt-modify, duration expiry, on Grizzly
    // Bears (me) — …` (issue #3488) — the AFFECTED PERMANENTS clause. Masked
    // for the same reason the per-card prefix above is: the names are the most
    // interpolated token in the line and say nothing about the class, while
    // the layer, the payload kind, the expiry kind and the reason after the
    // dash are the whole classification. Anchored on both ends — the field
    // prefix and the ` — ` the reason opens with — so no other message's " on "
    // can be caught by it.
    out = out.replace(
        /^(continuousEffects: .*?, on ).*?( — )/,
        "$1<permanents>$2"
    );
    return out.replace(/\d+/g, "N").replace(/\s+/g, " ").trim();
}

/** The scope an {@link UncapturedField} sits in, in the residue tables'
 *  vocabulary: `game state` → game, a seat → player, anything else is a
 *  card's `dropped` label → card. */
function uncapturedScope(entry: UncapturedField): ResidueScope {
    if (entry.where === "game state") return "game";
    if (entry.where === "me" || entry.where === "opp") return "player";
    return "card";
}

/** The `different-decision` sentence's frame (`lowerDecision`): the
 *  difference itself sits inside its parentheses, which the generic mask
 *  would collapse to one class for every decision. */
const DIFFERENT_DECISION =
    /^the rebuilt position offers a different decision \((.*)\) — this one cannot be captured as a scenario$/s;

/** A `different-decision` refusal's class: the candidate difference, each
 *  quoted move reduced to its leading verb (`<cast …>`), so "the rebuild lost
 *  an activation" and "the rebuild lost a cast" rank apart while two lost
 *  casts of different cards rank together. Any other shape falls back to
 *  {@link droppedMessageClass}. */
function differenceClass(error: string): string {
    const inner = DIFFERENT_DECISION.exec(error)?.[1];
    if (inner === undefined) return droppedMessageClass(error);
    return droppedMessageClass(
        inner.replace(/"(\S+)[^"]*"/g, (_, verb: string) => `<${verb} …>`)
    );
}

/**
 * What is BEHIND one refusal, deduplicated — the rows a cause table ranks.
 *
 *  - `state-not-captured`: the inexpressible fields the position carries, as
 *    `field (scope)` — the same `notCaptured` list the refusal's sentence
 *    names, read as data;
 *  - `stack-not-lowerable`: the FIELD of each stack blocker the refusal
 *    carries (`StackBlocker.field`);
 *  - `combat-not-captured`: the classes of the `combat:` notes that refused it;
 *  - `different-decision`: the candidate difference ({@link differenceClass});
 *  - every other kind (`lowering-threw`, `truncated-window`, …): its sentence's
 *    {@link droppedMessageClass}.
 */
export function refusalCauses(
    outcome: LoweringOutcome,
    notCaptured: readonly UncapturedField[]
): string[] {
    if (outcome.ok) return [];
    const causes = new Set<string>();
    switch (outcome.kind) {
        case "state-not-captured":
            for (const entry of notCaptured) {
                causes.add(`${entry.field} (${uncapturedScope(entry)})`);
            }
            break;
        case "stack-not-lowerable":
            for (const blocker of outcome.blockers ?? []) {
                causes.add(blocker.field);
            }
            break;
        case "combat-not-captured":
            for (const note of outcome.dropped) {
                if (note.startsWith(COMBAT_DROPPED_PREFIX)) {
                    causes.add(droppedMessageClass(note));
                }
            }
            break;
        case "different-decision":
            causes.add(differenceClass(outcome.error));
            break;
        default:
            causes.add(droppedMessageClass(outcome.error));
    }
    // A refusal is never causeless in the table: a list the switch could not
    // fill still ranks, under its own sentence.
    if (causes.size === 0) causes.add(droppedMessageClass(outcome.error));
    return [...causes];
}

/**
 * The MECHANIC family an inexpressible field belongs to, read off its NAME —
 * first matching rule wins, so the order is the discriminating one (a
 * `pendingTriggerBatch` is a mid-flight queue before it is a trigger).
 *
 * Deliberately a rule per name SHAPE, never a table of the ~200 fields: a
 * field added tomorrow files itself under its family, and one no rule
 * catches ranks under `other` with its name beside it, where a reader sees
 * the rule that is missing. The field rows are counted whatever family
 * they sit under; a field filed one family over moves that FAMILY's count,
 * never its own.
 */
export function fieldFamily(field: string): string {
    if (!DECLARED_STATE_FIELDS.has(field)) return STACK_ENTRY_KEY_FAMILY;
    for (const [family, pattern] of FIELD_FAMILY_RULES) {
        if (pattern.test(field)) return family;
    }
    return "other";
}

/** The family of an uncaptured key that is no field of the three state types:
 *  a `StackItem` key (`castById`, `targets`, `chosenX`, …) left on an object
 *  off the stack. Read off the disposition tables, never a name list, so a
 *  stack key added tomorrow that leaks the same way files itself here too. */
export const STACK_ENTRY_KEY_FAMILY = "stack-entry keys left off the stack";

/** Every key the three disposition tables declare — the complement is what
 *  {@link STACK_ENTRY_KEY_FAMILY} files. */
const DECLARED_STATE_FIELDS: ReadonlySet<string> = new Set([
    ...Object.keys(GAME_STATE_DISPOSITIONS),
    ...Object.keys(PLAYER_STATE_DISPOSITIONS),
    ...Object.keys(CARD_STATE_DISPOSITIONS),
]);

const FIELD_FAMILY_RULES: readonly (readonly [string, RegExp])[] = [
    [
        "client automation and preferences",
        /autoPass|passUntil|queuedEndTurn|preferences|prefs|autoOrder/i,
    ],
    [
        "mid-flight choices and queues",
        /^pending|^queued|^funded|pending$|priorityAfter|stagedEntries|replacementOrder|suspendedCost|castWindow|capturedBindings/i,
    ],
    [
        "damage prevention, redirection and regeneration",
        /prevent|shield|redirect|damageCap|damageLock|damageImmunity|regenerat/i,
    ],
    ["replacement effects", /replacement/i],
    ["player designations", /monarch|cityBlessing|speed|^emblems$/i],
    ["hidden zones", /^library$/],
    [
        "turn structure",
        /extraTurn|extraPhase|extraCombat|skip|untapLocked|^gameOver$/i,
    ],
    ["triggers", /trigger/i],
    [
        "casting permissions",
        /castable|^cast(From|Spell|Copy)|graveyardPlay|outsideGamePlay|foretell|foretold|plotted|prepared|flashback/i,
    ],
    [
        "how a permanent was cast",
        /evoked|overloaded|dashed|impended|bestowed|escaped|castOffSorcery|castDeclined|chosenXOnCast/i,
    ],
    ["combat requirements and restrictions", /attack|block|combat|saddled/i],
    ["costs and mana", /cost|mana/i],
    ["control", /control/i],
    [
        "zone-change riders",
        /exileOn|returnToHand|exileHeld|exiledBy|encodedOn|phasedOut|entryGrant|EntryCounters|EntryKeywords|AtLeave|putIntoGraveyard|leftGraveyard/i,
    ],
    [
        "play restrictions",
        /cannot|cant|restriction|locked|protection|counterImmunity|maxHandSize|landPlay|extraLandDrops/i,
    ],
    ["per-turn and per-game history", /CastThisTurn$/],
    [
        "characteristics: type, colour, text, copy, face",
        /colou?r|type|subtype|supertype|text|copy|animation|transform|meld|override|monstrous|solved|classLevel|chosen|pileLabel|holds|keywords|abilities|enchant|adventureOf|splitHalfOf|createdBy|linkedToken|entersAs|Seq$|exhausted|PTMods/i,
    ],
    [
        "per-turn and per-game history",
        /thisTurn|thisGame|dealt|damaged|lifeLost|actionsTaken|hasDrawn/i,
    ],
];

/** Keys present on `value` the disposition tables do not capture — the same
 *  complement `reportCardResidue` / `reportPlayerStateResidue` /
 *  `reportGameStateResidue` report and `lowerDecision` refuses on, through the
 *  same `uncapturedKeys`, so this file holds no copy of them. */
function residueKeys(
    value: object,
    captured: ReadonlySet<string>,
    judgedAnyway?: ReadonlySet<string>
): string[] {
    return uncapturedKeys(value, captured, undefined, judgedAnyway);
}

/** The inexpressible keys every position carries and is judged on anyway (the
 *  library) — counted by their own `dropped` class, never as residue. */
const PLAYER_JUDGED_ANYWAY = judgedAnywayKeys(PLAYER_STATE_DISPOSITIONS);
const GAME_JUDGED_ANYWAY = judgedAnywayKeys(GAME_STATE_DISPOSITIONS);

/** Observe ONE decision: is it judgeable, what did the lowering drop, and what
 *  state does no allowlist cover. Pure. */
/** What ONE stack object is, in the vocabulary the composition table ranks
 *  (issue #3456).
 *
 *  The question it exists to answer is which SHAPE a spec-expressible stack
 *  would need: a spell cast from a hand is the one a blade `cast` setup step
 *  already replays (`gre/ai/blade/types.ts`), a triggered ability is what
 *  `etb-trigger` / `phase-trigger` reach, and an activated ability is the one
 *  step whose real path (`activateAbilityOnState`, `convex/game.ts`) the
 *  browser cannot import at all (ADR 0074). So the kinds are named after the
 *  seam that could rebuild them, not after the CR object type.
 *
 *  The order of the tests is the discriminating one, not the CR one. A
 *  reflexive trigger (CR 603.2f — the Madness / Warp cast window) is BUILT as
 *  an inline delayed trigger (`pushReflexiveTrigger`, ADR 0048): it carries
 *  `delayedTriggerId` exactly as a delayed one does, and the only thing that
 *  tells them apart is its own `reflexiveTrigger` flag — so that flag has to
 *  be read FIRST or every reflexive trigger files as a delayed one, and the
 *  table would say no cast window ever blocked a verdict.
 *
 *  `isCopy` (CR 707.10) is orthogonal — a copy of a spell is still a spell for
 *  every rebuild purpose — so it QUALIFIES the kind instead of replacing it:
 *  a copy is the one object no `cast` step can ever produce. */
export function classifyStackObject(
    item: StackItem,
    decidingPlayerId: string
): string {
    const side =
        (item.controllerId ?? item.castById) === decidingPlayerId
            ? "own"
            : "opponent's";
    const kind = item.reflexiveTrigger
        ? "reflexive trigger"
        : item.delayedTriggerId
          ? "delayed trigger"
          : item.triggeredAbilityId || item.triggerSourceId
            ? "triggered ability"
            : item.abilityId
              ? "activated ability"
              : item.castFromZone === "graveyard"
                ? "spell (cast from a graveyard)"
                : "spell";
    const copy = item.isCopy ? "copy of a " : "";
    return `${copy}${kind} (${side})`;
}

/** Keys a stack object carries that the card allowlist does not cover.
 *
 *  DERIVED from `CARD_STATE_ALLOWLIST`, never a hand-written list of the
 *  ~40 `StackItem` extras, for the same reason the residue tables are derived:
 *  a cast-commit snapshot added tomorrow (the `unkickedCostPayments` of the
 *  next ADR 0085) must appear here on its own, or the table would quietly keep
 *  claiming a declarative `stack:` field owes only what someone remembered to
 *  type. `castById` is excluded because it is the object's CONTROLLER, which
 *  the composition table already reports per row. */
function stackPayloadKeys(item: StackItem): string[] {
    const out: string[] = [];
    for (const [key, value] of Object.entries(item)) {
        if (key === "castById") continue;
        if (CARD_STATE_ALLOWLIST.has(key)) continue;
        if (value === undefined) continue;
        out.push(key);
    }
    return out;
}

export function observeDecision(
    state: GameState,
    botId: string,
    chosenDescription: string
): DecisionObservation {
    const outcome = lowerDecision(state, botId, chosenDescription);

    // The dropped tally is taken from `specFromState` DIRECTLY, not from the
    // refusal's own `dropped`: a refusal that fires before the lowering ever
    // runs (`lowering-threw` on a hidden identity) carries an empty list,
    // and reading it would make the decision look lossless. The stack
    // blockers come from the same call for the same reason — they are
    // PRESENT on a decision whatever refused it first.
    const droppedClasses = new Set<string>();
    const stackBlockers = new Set<string>();
    let notCaptured: UncapturedField[] = [];
    for (const blocker of offStackObjectBlockers(state)) {
        stackBlockers.add(blocker.field);
    }
    try {
        const lowered = specFromState(state, { mySeatId: botId });
        for (const message of lowered.dropped) {
            droppedClasses.add(droppedMessageClass(message));
        }
        for (const blocker of lowered.stackBlockers) {
            stackBlockers.add(blocker.field);
        }
        notCaptured = lowered.notCaptured;
    } catch (error) {
        droppedClasses.add(
            `<specFromState threw> ${droppedMessageClass(
                error instanceof Error ? error.message : `${error}`
            )}`
        );
    }

    const card = new Set<string>();
    const player = new Set<string>();
    for (const seat of state.players) {
        for (const key of residueKeys(
            seat,
            PLAYER_STATE_ALLOWLIST,
            PLAYER_JUDGED_ANYWAY
        )) {
            player.add(key);
        }
        for (const zone of LOWERED_ZONES) {
            for (const instance of seat[zone] as CardInstanceState[]) {
                for (const key of residueKeys(instance, CARD_STATE_ALLOWLIST)) {
                    card.add(key);
                }
            }
        }
    }

    const stack = new Set<string>();
    const stackPayload = new Set<string>();
    for (const item of state.stack) {
        stack.add(classifyStackObject(item, botId));
        for (const key of stackPayloadKeys(item)) stackPayload.add(key);
    }
    if (state.stack.length > 0) {
        stack.add(`depth: ${state.stack.length} object(s)`);
    }

    return {
        refusal: outcome.ok ? null : outcome.kind,
        refusalCauses: refusalCauses(outcome, notCaptured),
        droppedClasses: [...droppedClasses],
        residue: {
            card: [...card],
            player: [...player],
            game: residueKeys(state, GAME_STATE_ALLOWLIST, GAME_JUDGED_ANYWAY),
        },
        stack: state.stack.length === 0 ? null : [...stack],
        stackPayload: [...stackPayload],
        stackBlockers: [...stackBlockers],
    };
}

/** Accumulates observations into a report. Separate from the game loop so a
 *  test can feed it hand-built observations. */
export class LoweringSweepTally {
    private decisions = 0;
    private judgeable = 0;
    private readonly refusals = Object.fromEntries(
        VERDICT_REFUSAL_KINDS.map((kind) => [kind, 0])
    ) as Record<VerdictRefusalKind, number>;
    private readonly causes = new Map<VerdictRefusalKind, Map<string, number>>(
        VERDICT_REFUSAL_KINDS.map((kind) => [kind, new Map()])
    );
    private readonly families = new Map<string, number>();
    private readonly familyFields = new Map<string, Map<string, number>>();
    private readonly dropped = new Map<string, number>();
    private readonly residue: Record<ResidueScope, Map<string, number>> = {
        card: new Map(),
        player: new Map(),
        game: new Map(),
    };
    private readonly endReasons = new Map<string, number>();
    private games = 0;
    private stackDecisions = 0;
    private readonly stackObjects = new Map<string, number>();
    private readonly stackPayload = new Map<string, number>();
    private readonly stackBlockers = new Map<string, number>();
    private stackTriggerBlocked = 0;
    private stackBlockerDecisions = 0;

    add(observation: DecisionObservation): void {
        this.decisions += 1;
        if (observation.refusal === null) this.judgeable += 1;
        else {
            this.refusals[observation.refusal] += 1;
            const causes = this.causes.get(observation.refusal)!;
            for (const cause of observation.refusalCauses) bump(causes, cause);
        }
        if (observation.refusal === "state-not-captured") {
            const touched = new Set<string>();
            for (const label of observation.refusalCauses) {
                const family = fieldFamily(label.split(" ")[0]);
                touched.add(family);
                let fields = this.familyFields.get(family);
                if (!fields) {
                    fields = new Map();
                    this.familyFields.set(family, fields);
                }
                bump(fields, label);
            }
            for (const family of touched) bump(this.families, family);
        }
        for (const label of observation.droppedClasses) {
            bump(this.dropped, label);
        }
        for (const scope of ["card", "player", "game"] as const) {
            for (const key of observation.residue[scope]) {
                bump(this.residue[scope], key);
            }
        }
        if (observation.stack !== null) {
            this.stackDecisions += 1;
            for (const label of observation.stack) {
                bump(this.stackObjects, label);
            }
            for (const key of observation.stackPayload) {
                bump(this.stackPayload, key);
            }
        }
        if (
            observation.stack !== null ||
            observation.stackBlockers.length > 0
        ) {
            this.stackBlockerDecisions += 1;
        }
        for (const field of observation.stackBlockers) {
            bump(this.stackBlockers, field);
        }
        if (observation.stackBlockers.some(isTriggerBlocker)) {
            this.stackTriggerBlocked += 1;
        }
    }

    endGame(reason: GameEndReason): void {
        this.games += 1;
        bump(this.endReasons, reason);
    }

    report(
        config: LoweringSweepConfig,
        pairings: PairingRow[] = []
    ): LoweringSweepReport {
        return {
            config,
            pairings,
            games: this.games,
            endReasons: Object.fromEntries(
                [...this.endReasons].sort(byCountThenLabel)
            ),
            decisions: this.decisions,
            judgeable: this.judgeable,
            refusals: { ...this.refusals },
            refusalCauses: Object.fromEntries(
                VERDICT_REFUSAL_KINDS.map((kind) => [
                    kind,
                    rank(this.causes.get(kind)!),
                ])
            ) as Record<VerdictRefusalKind, SweepRow[]>,
            notCapturedFamilies: rank(this.families).map((row) => ({
                ...row,
                fields: rank(this.familyFields.get(row.label)!),
            })),
            dropped: rank(this.dropped),
            stackDecisions: this.stackDecisions,
            stackObjects: rank(this.stackObjects),
            stackPayload: rank(this.stackPayload),
            stackBlockerDecisions: this.stackBlockerDecisions,
            stackBlockers: rank(this.stackBlockers),
            stackTriggerBlocked: this.stackTriggerBlocked,
            residue: {
                card: rank(this.residue.card),
                player: rank(this.residue.player),
                game: rank(this.residue.game),
            },
        };
    }
}

function bump(counter: Map<string, number>, key: string, by = 1): void {
    counter.set(key, (counter.get(key) ?? 0) + by);
}

/** Count descending, then label ascending — a total order, so two runs of the
 *  same seeds print the same rows in the same sequence. */
function byCountThenLabel(a: [string, number], b: [string, number]): number {
    return b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
}

function rank(counter: Map<string, number>): SweepRow[] {
    return [...counter]
        .sort(byCountThenLabel)
        .map(([label, decisions]) => ({ label, decisions }));
}

/**
 * Play `config.gamesPerPairing` deterministic self-play games of every
 * pairing, in config order, and observe EVERY Bot decision on the way.
 *
 * The observation hook is the harness's own injectable `searchFn`: it runs the
 * production `search`, then lowers the position the search just decided on.
 * That keeps `playGame.ts` untouched — the loop the sweep measures is the loop
 * self-play already runs, with nothing added for measurement's sake.
 */
export function runLoweringSweep(
    config: LoweringSweepConfig,
    shard: LoweringSweepShard = { index: 0, count: 1 }
): LoweringSweepReport {
    if (
        !Number.isInteger(shard.count) ||
        shard.count < 1 ||
        !Number.isInteger(shard.index) ||
        shard.index < 0 ||
        shard.index >= shard.count
    ) {
        throw new Error(`shard ${shard.index}/${shard.count} is not a shard`);
    }
    const tally = new LoweringSweepTally();
    const pairings: PairingRow[] = [];
    for (let p = 0; p < config.pairings.length; p++) {
        if (p % shard.count !== shard.index) continue;
        const pairing = config.pairings[p];
        const row: PairingRow = {
            ...pairing,
            games: 0,
            decisions: 0,
            judgeable: 0,
        };
        pairings.push(row);
        for (let game = 0; game < config.gamesPerPairing; game++) {
            playObservedGame(tally, row, config.seed + game, config.iterations);
        }
    }
    return tally.report(config, pairings);
}

/** Which slice of a config's pairings one process plays: pairing `p` belongs
 *  to shard `p % count`. A game's outcome depends only on its pairing, seed
 *  and budget, so shards run in parallel processes and
 *  {@link mergeLoweringReports} adds them back into the table one process
 *  would have printed, byte for byte. */
export type LoweringSweepShard = { index: number; count: number };

/** Sum shard reports of ONE config into the report of the whole run. Every
 *  count is a sum and every table is re-ranked by the same total order the
 *  tally ranks by, so the merge equals the unsharded run exactly. Refuses
 *  reports of different configs, and a pairing reported twice. */
export function mergeLoweringReports(
    reports: readonly LoweringSweepReport[]
): LoweringSweepReport {
    if (reports.length === 0) throw new Error("nothing to merge");
    const config = reports[0].config;
    const configKey = JSON.stringify(config);
    for (const report of reports) {
        if (JSON.stringify(report.config) !== configKey) {
            throw new Error("cannot merge reports of different sweep configs");
        }
    }
    const pairingKey = (p: LoweringPairing) => `${p.deckA}\u0000${p.deckB}`;
    const order = new Map(config.pairings.map((p, i) => [pairingKey(p), i]));
    const pairings = reports.flatMap((r) => r.pairings);
    if (new Set(pairings.map(pairingKey)).size !== pairings.length) {
        throw new Error("a pairing is reported by more than one shard");
    }
    pairings.sort(
        (a, b) => order.get(pairingKey(a))! - order.get(pairingKey(b))!
    );
    const sum = (pick: (r: LoweringSweepReport) => number) =>
        reports.reduce((total, r) => total + pick(r), 0);
    const rows = (pick: (r: LoweringSweepReport) => readonly SweepRow[]) =>
        mergeRows(reports.map(pick));
    const families = new Map<string, number>();
    const familyFields = new Map<string, SweepRow[][]>();
    for (const report of reports) {
        for (const family of report.notCapturedFamilies) {
            bump(families, family.label, family.decisions);
            familyFields.set(family.label, [
                ...(familyFields.get(family.label) ?? []),
                family.fields,
            ]);
        }
    }
    const endReasons = new Map<string, number>();
    for (const report of reports) {
        for (const [reason, count] of Object.entries(report.endReasons)) {
            bump(endReasons, reason, count);
        }
    }
    return {
        config,
        pairings,
        games: sum((r) => r.games),
        endReasons: Object.fromEntries([...endReasons].sort(byCountThenLabel)),
        decisions: sum((r) => r.decisions),
        judgeable: sum((r) => r.judgeable),
        refusals: Object.fromEntries(
            VERDICT_REFUSAL_KINDS.map((kind) => [
                kind,
                sum((r) => r.refusals[kind]),
            ])
        ) as Record<VerdictRefusalKind, number>,
        refusalCauses: Object.fromEntries(
            VERDICT_REFUSAL_KINDS.map((kind) => [
                kind,
                rows((r) => r.refusalCauses[kind]),
            ])
        ) as Record<VerdictRefusalKind, SweepRow[]>,
        notCapturedFamilies: rank(families).map((row) => ({
            ...row,
            fields: mergeRows(familyFields.get(row.label)!),
        })),
        dropped: rows((r) => r.dropped),
        stackDecisions: sum((r) => r.stackDecisions),
        stackObjects: rows((r) => r.stackObjects),
        stackPayload: rows((r) => r.stackPayload),
        stackBlockerDecisions: sum((r) => r.stackBlockerDecisions),
        stackBlockers: rows((r) => r.stackBlockers),
        stackTriggerBlocked: sum((r) => r.stackTriggerBlocked),
        residue: {
            card: rows((r) => r.residue.card),
            player: rows((r) => r.residue.player),
            game: rows((r) => r.residue.game),
        },
    };
}

function mergeRows(lists: readonly (readonly SweepRow[])[]): SweepRow[] {
    const counter = new Map<string, number>();
    for (const list of lists) {
        for (const row of list) bump(counter, row.label, row.decisions);
    }
    return rank(counter);
}

/** One deterministic game of `row`'s pairing, every searched decision
 *  observed into `tally` and counted on `row`. */
function playObservedGame(
    tally: LoweringSweepTally,
    row: PairingRow,
    seed: number,
    iterations: number
): void {
    const players = [
        deckIdToPlayerInput(row.deckA, 0, "A"),
        deckIdToPlayerInput(row.deckB, 1, "B"),
    ];
    const state = createInitialGameState(players, seed);
    const observing: typeof search = (
        position,
        playerId,
        budget,
        searchSeed,
        knowledge,
        repetition
    ) => {
        const move = search(
            position,
            playerId,
            budget,
            searchSeed,
            knowledge,
            repetition
        );
        if (move) {
            const observation = observeDecision(
                position,
                playerId,
                describeMove(move, position)
            );
            tally.add(observation);
            row.decisions += 1;
            if (observation.refusal === null) row.judgeable += 1;
        }
        return move;
    };
    const result = runHeadlessGame(
        state,
        { id: "A", budget: { iterations } },
        { id: "B", budget: { iterations } },
        seed,
        observing
    );
    tally.endGame(result.reason);
    row.games += 1;
}

/** The ranked table, as text. Pure — a caller prints it. */
export function formatLoweringReport(report: LoweringSweepReport): string {
    const { config } = report;
    const lines: string[] = [
        "LOWERING SWEEP (issue #3461) — which Bot decisions can carry a Verdict",
        `  decks     ${describeDecks(config.pairings)}`,
        `  games     ${report.games} (${config.pairings.length} pairing(s) × ${config.gamesPerPairing}, seeds ${config.seed}..${config.seed + config.gamesPerPairing - 1}, ${config.iterations} iterations)`,
        `  ended     ${Object.entries(report.endReasons)
            .map(([reason, count]) => `${reason}=${count}`)
            .join(" ")}`,
        "",
        `  JUDGEABLE ${report.judgeable} / ${report.decisions} decisions (${share(report.judgeable, report.decisions)})`,
        "",
        "  Headless self-play is a PERFECT-INFORMATION corpus: no hand carries",
        "  PLACEHOLDER_CARD_ID, so no lowering here produces a `hiddenHand`",
        "  (issue #3452) and nothing exercises the path a browser capture takes",
        "  through it. This share is the engine's ceiling, not the debug",
        "  panel's success rate in a browser.",
        "",
    ];

    const refusalRows = VERDICT_REFUSAL_KINDS.map((kind) => ({
        label: kind,
        decisions: report.refusals[kind],
    })).sort(
        (a, b) =>
            b.decisions - a.decisions ||
            (a.label < b.label ? -1 : a.label > b.label ? 1 : 0)
    );

    lines.push(
        ...section(
            "REFUSALS — why a decision could not become a Verdict (FIRST cause only)",
            refusalRows,
            report.decisions
        )
    );
    lines.push(
        "  A refusal is the first check that fired, in `lowerDecision`'s own",
        "  order — so a zero here means 'never the first cause', never 'never",
        "  present'. What is PRESENT is the DROPPED table below, which is taken",
        "  from `specFromState` directly on every decision, refused or not.",
        ""
    );
    lines.push(
        ...familySection(
            `STATE NOT CAPTURED — inexpressible field families behind the refusal, by decisions refused (of ${report.refusals["state-not-captured"]})`,
            report.notCapturedFamilies,
            report.refusals["state-not-captured"]
        )
    );
    for (const { label: kind, decisions } of refusalRows) {
        if (kind === "state-not-captured" || decisions === 0) continue;
        lines.push(
            ...section(
                `CAUSES (${kind}) — what is behind the refusal, by decisions refused (of ${decisions})`,
                report.refusalCauses[kind as VerdictRefusalKind],
                decisions
            )
        );
    }
    lines.push(
        ...section(
            "DROPPED — specFromState message classes, by decisions touched",
            report.dropped,
            report.decisions
        )
    );
    lines.push(
        "  The three `live-only state not captured` rows are the RESIDUE tables",
        "  below, rolled up with their keys masked away — read them there, not",
        "  as three separate causes at the top of this one.",
        ""
    );
    lines.push(
        ...section(
            `STACK (issue #3456) — what is ON it, by decisions touched (of ${report.stackDecisions} with a non-empty stack)`,
            report.stackObjects,
            report.stackDecisions
        )
    );
    lines.push(
        ...section(
            "STACK PAYLOAD — keys those objects carry that no card allowlist covers",
            report.stackPayload,
            report.stackDecisions
        )
    );
    lines.push(
        ...section(
            "STACK BLOCKERS (issue #3514) — the field that withheld the declared stack, by decisions touched",
            report.stackBlockers,
            report.stackBlockerDecisions
        )
    );
    lines.push(
        `  trigger fields among the blockers: ${report.stackTriggerBlocked} decision(s) (${share(
            report.stackTriggerBlocked,
            report.stackBlockerDecisions
        )} of ${report.stackBlockerDecisions} decisions with a stack or a mid-flight payment) — the ceiling issue #3516 could free`,
        ""
    );
    lines.push(
        "  Both shares are of the STACK population, not of all decisions — the",
        "  question is what a spec-expressible stack would have to carry, and",
        "  the payload table is what a declarative `stack:` field would owe.",
        ""
    );
    for (const scope of ["game", "player", "card"] as const) {
        lines.push(
            ...section(
                `RESIDUE (${scope}) — keys no allowlist covers, by decisions touched`,
                report.residue[scope],
                report.decisions
            )
        );
    }
    lines.push(...pairingSection(report.pairings));
    return lines.join("\n");
}

/** The header's deck line: the one matchup, or the round-robin's deck list. */
function describeDecks(pairings: readonly LoweringPairing[]): string {
    if (pairings.length === 1) {
        return `${pairings[0].deckA} vs ${pairings[0].deckB}`;
    }
    const decks = [...new Set(pairings.flatMap((p) => [p.deckA, p.deckB]))];
    return `${pairings.length} pairings of ${decks.length} decks: ${decks.join(", ")}`;
}

/** Each family ranked, its fields ranked under it, both as shares of the
 *  decisions the refusal took. */
function familySection(
    title: string,
    families: readonly FamilyRow[],
    total: number
): string[] {
    const lines = [title];
    if (families.length === 0) {
        lines.push("  (none)", "");
        return lines;
    }
    for (const family of families) {
        lines.push(row(family, total, 2));
        for (const field of family.fields) lines.push(row(field, total, 18));
    }
    lines.push(
        "",
        "  A decision carrying fields of two families counts once in each: the",
        "  family rows are not additive, and neither are the field rows.",
        ""
    );
    return lines;
}

/** Decisions and judgeable share per pairing, in config order. */
function pairingSection(pairings: readonly PairingRow[]): string[] {
    if (pairings.length < 2) return [];
    const lines = [
        "PAIRINGS — decisions and judgeable share per pairing, in run order",
    ];
    for (const p of pairings) {
        lines.push(
            `  ${String(p.decisions).padStart(7)}  ${share(
                p.judgeable,
                p.decisions
            ).padStart(6)}  ${p.deckA} vs ${p.deckB} (${p.games} game(s))`
        );
    }
    lines.push("");
    return lines;
}

function row(entry: SweepRow, total: number, indent: number): string {
    return `${" ".repeat(indent)}${String(entry.decisions).padStart(7)}  ${share(
        entry.decisions,
        total
    ).padStart(6)}  ${entry.label}`;
}

function section(title: string, rows: SweepRow[], total: number): string[] {
    const lines = [title];
    if (rows.length === 0) {
        lines.push("  (none)", "");
        return lines;
    }
    for (const entry of rows) lines.push(row(entry, total, 2));
    lines.push("");
    return lines;
}

function share(count: number, total: number): string {
    return total === 0 ? "0.0%" : `${((count / total) * 100).toFixed(1)}%`;
}
