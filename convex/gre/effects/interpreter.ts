// Effect Script interpreter (ADR 0045, issues #800 / #802 / #805). Executes a
// card's `effects[]` — an ordered list of declarative Ops — by calling the
// existing SpellContext primitives, one Op at a time, top to bottom (CR 608.2c
// — follow the spell's instructions in the order written).
//
// One execution path: the compiled script is returned as a plain resolve
// closure through the same `getResolveFn` seam that serves imperative
// `resolve()` bodies and `effect` shorthands, so the stack-resolution engine
// (`gre/state.ts`) never knows which authoring mode a card used.
//
// SUSPENSION / RESUME. A `choice` Op requests a mid-resolution
// player decision through `SpellContext.requestChoice` — the SAME Pending
// Choice pipeline imperative cards use (CR 608.2 / 101.4): the engine
// enqueues a PendingChoice, the generic prompt UI renders it, and the generic
// `submitResolutionChoice` mutation commits the picks. The interpreter
// checkpoints the CURRENT Op index in the stack item's `resolutionStep`
// (via the `setScriptCheckpoint` plumbing) BEFORE executing each Op, exactly
// as the engine does for `resolveSteps`, so:
//   - on suspension the item stays on the stack with the checkpoint set;
//   - on resume execution restarts AT the suspended Op (earlier Ops — which
//     may be irreversible — never re-run, CR 608.3);
//   - `requestChoice` keys its `collectedChoices` entry under the Op index,
//     so the re-executed choice Op reads the submitted picks back instead of
//     re-prompting.
//
// BINDINGS (ADR 0045 `bind` construct) survive suspension because they are
// stored IN `collectedChoices` — the stack item's already-persisted,
// already-wire-safe answer store (serialized by `serialize.ts`, cleared by
// the engine on completion). Two binding families:
//   - SNAPSHOT bindings (destroy/exile `bind`, the implicit `$source`): the
//     bound object's power/toughness/controller captured BEFORE any zone
//     change (CR 608.2h / 603.10 last-known information), written through
//     `noteChoice` as the string triple [power, toughness, controller];
//   - PICKS bindings (a `choice` Op's `bind`): the chooser's submitted
//     instance ids — these ARE the `requestChoice` entry (the Op uses its
//     binding name as the choiceId), so no extra write is needed.
// Refs read through `recallChoice`, which scans every step's entries — the
// static validator guarantees a ref's position (numeric / player / picks)
// agrees with its binding's family, so the stored array's interpretation is
// unambiguous. No new GameState or StackItem field is introduced: the
// serialization drift guard needs nothing.
//
// The value grammar is exactly literal | ref | count | X | counters (ADR 0045
// frozen grammar — X issue #852, counters issue #1015; both thin skins over an
// existing SpellContext primitive, neither a new structural construct). The
// `if` structural construct is a registered Op
// (`{ op: "if", predicate, then, else? }`) whose executor runs the matching
// branch through `runOpList`. Because a branch may itself contain a
// suspending Op AFTER a side-effecting one, the checkpoint is a PRE-ORDER
// LINEAR POSITION over the whole nested Op tree (a shared cursor threaded
// through `runOpList`), NOT the top-level index: the position of the Op that
// suspended is stored, and on resume the tree is re-walked with every Op whose
// position is BEFORE the checkpoint skipped (its side effect already ran, CR
// 608.3), so only the suspending Op — and the Ops after it — execute. An `if`
// on the skip side still re-evaluates its predicate (a stored, deterministic
// binding) and descends the same branch, keeping positions aligned; a
// completed Op nested inside that branch is skipped by the same position rule.
// `forEach` (the fourth and final construct — the grammar is now
// closed) reuses the SAME cursor: each iteration re-walks the body through
// `runOpList`, so body Ops get fresh positions per iteration and a body
// `choice` Op resumes at its exact (iteration, Op). forEach adds two things the
// cursor does not give for free — a FROZEN member set (CR 608.2i, persisted so
// a resume re-iterates the identical set) and PER-ITERATION binding scoping (so
// the same `choice` re-prompts each iteration); see the forEach machinery
// below. The Op vocabulary is governed by `EFFECT_OP_REGISTRY` in
// `convex/cards/mechanicsRegistry.ts`; the interpreter-coverage guard test
// keeps `OP_EXECUTORS` and that census in exact 1:1 correspondence.

import { COLORED_MANA_COLORS, LAND_SUBTYPE_MANA } from "../manaColors";
import type {
    RevealRouteDestination,
    DrawStepPlan,
    AuthoredEntryState,
    Color,
    ControlChangeCondition,
    DynamicMayPayManaCost,
    DynamicMayPayEnergyCost,
    DynamicMayPayGenericManaCost,
    EffectCaptureSource,
    EffectCardFilter,
    EffectComparisonOp,
    EffectLibraryPosition,
    EffectMode,
    EffectCountSpec,
    TargetCountQuantity,
    EffectDifferenceTallyOperand,
    EffectExiledWithSourceSelector,
    EffectForEachSelector,
    EffectRef,
    EffectListSelector,
    EffectObjectSelector,
    EffectOp,
    EffectCopyExcept,
    CopyEffectOptions,
    EachDamagePlayerRef,
    EachDamagePlayerScope,
    EffectPileObjectSelector,
    EffectPicksZone,
    EffectPlayerRef,
    EntryAdditions,
    EffectPredicate,
    EffectScaledOperand,
    EffectSignedValue,
    EffectTargetRef,
    EffectTotalPowerValue,
    EffectValue,
    EffectZonePositionSelector,
    GainControlDuration,
    ManaCost,
    MayPayCost,
    EffectSumValue,
    CardType,
    MillRepeatCondition,
    MovableZone,
    PermanentFilter,
    SpellContext,
    TargetSelection,
    TextChange,
    TokenSpec,
    TriggerGrantPayload,
} from "../../cards/types";
import type { DamageSourceFilter } from "../../cards/filters";
import {
    BASIC_LAND_SUBTYPES,
    chosenColorOf,
    countGraveyardCardTypes,
    isChoiceCountRange,
    legalTargetSlots,
    PLAYER_COUNTER_KINDS,
    tallyMostCommonColors,
} from "../../cards/types";
import type {
    FlipRecord,
    LookDistributeDestination,
    RealizedOutcome,
} from "../types";
import { getEventFieldRow } from "../../cards/mechanicsRegistry";
import type { EventFieldFamily } from "../../cards/mechanicsRegistry";
import { resolveTokenTriggeredAbilities } from "../../cards/tokenTriggeredAbilities";
import { parseProtectionFromColor } from "../protection";
import { COLOR_WORD_TO_CODE, COLOR_WORDS } from "../textChanges";
import { typeLineMatcher } from "../activationPrecondition";
import {
    parseSnapshotNameRef,
    parseTargetNameRef,
    parseTargetStatRef,
    type TargetStat,
    SOURCE_CHOSEN_SUBTYPE_REF,
    SOURCE_CHOSEN_X_ON_CAST_REF,
    SOURCE_MANA_SPENT_ON_CAST_REF,
} from "./targetRef";
import { librarySearchFloor } from "./librarySearchFloor";
import { offeredDraw } from "./offeredDraw";
import { firstEventObjectRef } from "../eventObjectSubject";
import { tallyVotes } from "../voteTally";
import { keywordDenotes } from "../hexproofQuality";
import {
    castProvenanceHolds,
    castRecordOfEntry,
} from "../../cards/castProvenance";
import { distinctColorsSpent } from "../../cards/entersWith";
import {
    categorizedEligibleIds,
    maxCategorizedPicks,
    minCategorizedCover,
    forcedCategorizedCover,
} from "../categorizedPick";
import { distinctEligibleIds, maxDistinctPicks } from "../distinctPick";
import { maxPicksUnderTotalManaValue } from "../totalManaValuePick";
import { manaCostsEqual } from "../constants";
import { readTaggedNumber, writeTaggedNumber } from "../numberBinding";
import {
    BASIC_LAND_SUBTYPE_ORDER,
    CREATURE_SUBTYPES,
    LAND_SUBTYPES,
} from "../../oracle/grammar/shared/subtypes";
import { attachmentsLast } from "../umbraArmor";
import {
    FORAGE_EXILE_COUNT,
    FORAGE_FOOD_FILTER,
    FORAGE_HALF_LABEL,
    openForageHalves,
} from "../forage";
import { announceResolveTimeCastTargets } from "./resolveTimeCastTargets";
import { unsupportedEffectShape } from "./unsupportedShape";
import {
    isSimultaneousPlayerMayPayBody,
    mayPayBodyPhase,
} from "./simultaneousPlayers";

/** CR 205.3m (issue #3721) — the creature-type table as an `option-pick`
 *  option list, built ONCE at module load (it is a ~280-entry constant, and
 *  rebuilding it per resolution would allocate it on every `chooseCreatureType`
 *  suspension and resume). `id === label === subtype` here, but all three are
 *  written out: `subtype` is the field `subtypeModePrior` (`gre/ai/
 *  choicePriors.ts`) and the client combobox read, and its own doc comment is
 *  explicit that a consumer must never have to assume the three coincide.
 *  Sorted so the list a player scrolls — and the one a persisted choice
 *  replays against — is stable across runs; `CREATURE_SUBTYPES` is a Set,
 *  whose iteration order is its insertion order and therefore the CR
 *  transcription's, not alphabetical. */
const CREATURE_TYPE_OPTIONS: SubtypeOption[] = subtypeOptions(
    [...CREATURE_SUBTYPES].sort()
);

/** CR 205.3i — the land-type table as an `option-pick` option list, built
 *  once and sorted for the reason `CREATURE_TYPE_OPTIONS` gives. */
const LAND_TYPE_OPTIONS: SubtypeOption[] = subtypeOptions(
    [...LAND_SUBTYPES].sort()
);

/** CR 305.6 — the five basic land types, in the order the rule prints them
 *  (the order "the basic land type of your choice" already offers them in). */
const BASIC_LAND_TYPE_OPTIONS: SubtypeOption[] = subtypeOptions(
    BASIC_LAND_SUBTYPE_ORDER
);

type SubtypeOption = { id: string; label: string; subtype: string };

function subtypeOptions(subtypes: readonly string[]): SubtypeOption[] {
    return subtypes.map((subtype) => ({
        id: subtype,
        label: subtype,
        subtype,
    }));
}

/** The shared executor core of the subtype-choice Ops (`chooseCreatureType`,
 *  `chooseLandType`): ask `op.player` to pick ONE of `options` (CR 205.3e —
 *  one, and only one, existing subtype of the right family), the binding name
 *  doubling as the `choiceId`. Suspends until the answer is in; skipped when
 *  the chooser is gone (CR 101.3). */
function requestSubtypeChoice(
    ctx: SpellContext,
    op: { player: EffectPlayerRef; prompt: string; bind: string },
    options: SubtypeOption[]
): OpOutcome {
    const playerId = resolvePlayerRef(ctx, op.player);
    if (playerId === undefined) return; // CR 101.3 — chooser gone, skip
    const chosen = ctx.requestOptionChoice({
        playerId,
        choiceId: op.bind,
        prompt: op.prompt,
        options,
    });
    if (chosen === undefined) return "suspend"; // enqueued — wait
}

/** CR 709.5f/5g — the half the resolving controller chooses among
 *  `candidates`: the only one without a prompt, else an `option-pick` naming
 *  each half. `"suspend"` while the answer is pending; `undefined` for a
 *  recorded answer that is no longer a candidate. */
function chooseHalf(
    ctx: SpellContext,
    candidates: readonly ("left" | "right")[],
    names: { left: string; right: string },
    verb: "Unlock" | "Lock"
): "left" | "right" | "suspend" | undefined {
    if (candidates.length === 1) return candidates[0];
    const chosen = ctx.requestOptionChoice({
        playerId: ctx.controller,
        // `requestOptionChoice` folds this Op's checkpointed position into
        // the key, so a fixed id is unique.
        choiceId: HALF_CHOICE_ID,
        prompt: `${verb} which door?`,
        options: candidates.map((side) => ({ id: side, label: names[side] })),
    });
    if (chosen === undefined) return "suspend";
    return candidates.find((side) => side === chosen);
}

const HALF_CHOICE_ID = "half";

/** The two picks of an `addTextChange` Op: the word replaced, then its
 *  replacement. `requestOptionChoice` folds the Op's checkpointed position
 *  into each key, so fixed ids are unique per Op. */
const TEXT_CHANGE_FROM_CHOICE_ID = "textChangeFrom";
const TEXT_CHANGE_TO_CHOICE_ID = "textChangeTo";

function textChangeWordLabel(word: string): string {
    return word.charAt(0).toUpperCase() + word.slice(1);
}

/** A colour word's swatch on its option; a land type has none. */
function textChangeWordColor(change: TextChange): { color?: Color } {
    if (change.kind !== "color-word") return {};
    const color = COLOR_WORD_TO_CODE[change.from];
    return color ? { color } : {};
}

type OpOf<K extends EffectOp["op"]> = Extract<EffectOp, { op: K }>;

/** An executor's outcome: `undefined` = the Op ran (or was skipped per
 *  CR 608.2b) and the script continues; `"suspend"` = the Op enqueued a
 *  Pending Choice and the script must stop HERE — the engine leaves the item
 *  on the stack and the checkpointed Op re-runs on resume. An Op that parked a
 *  permanent on an as-enters choice (ADR 0100 D5) suspends too, but reports
 *  nothing: `runOpList` detects that one from the parked count. */
type OpOutcome = void | "suspend";

/** The resume cursor threaded through `runOpList` (issue #806). `pos` is a
 *  monotonic pre-order counter assigned to every Op in the whole nested tree;
 *  `resume` is the checkpointed position of the Op that suspended (or -1 on a
 *  fresh run). An Op whose position is `< resume` already completed on an
 *  earlier run and is SKIPPED (CR 608.3 — its side effect never replays);
 *  structural Ops (`if`) still descend so positions stay aligned across the
 *  re-walk. The suspending Op sits at exactly `resume`, so it re-runs and reads
 *  its stored answer back. */
type Cursor = { pos: number; readonly resume: number };

/** Snapshot layout inside `collectedChoices` (see module doc):
 *  [0] power, [1] toughness, [2] controller, [3] instance id, [4] mana value,
 *  [5] owner — all strings (the store is the same `string[]` shape every
 *  collected answer uses). The id slot lets a `forEach` body act
 *  ON the snapshotted object (`{ ref: "$each" }` in an object position);
 *  snapshots written before the id slot existed lack it, and readers treat a missing id as
 *  "no object". The mana-value slot is 0 for pre-existing
 *  snapshots (`Number("")` reads back as `NaN`, but no card predates
 *  `ref.manaValue` support so nothing reads a missing slot). The owner slot
 *  is DISTINCT from controller (CR 108.3 — ownership never
 *  changes, control can) — "return X to its OWNER's hand, that player
 *  discards" (Recoil) must read owner, not whoever currently controls a
 *  stolen permanent (Spinal Embrace). A snapshot written before the owner slot existed lacks
 *  this slot; `snap[SNAP_OWNER]` then reads `undefined` and `resolvePlayerRef`
 *  skips the dependent Op (CR 608.2b) exactly like a missing id — no shipped
 *  card round-trips a pre-owner-slot snapshot across this deploy, so no migration
 *  is needed. */
const SNAP_POWER = 0;
const SNAP_TOUGHNESS = 1;
export const SNAP_CONTROLLER = 2;
export const SNAP_ID = 3;
const SNAP_MANA_VALUE = 4;
export const SNAP_OWNER = 5;

/** CR 701.65a — "by paying {2} rather than paying its mana cost". */
const AIRBEND_CAST_COST: ManaCost = { X: 2 };
/** CR 205 / 110.1 (issue #1311) — "1" if the snapshotted object was a
 *  permanent card (its types included at least one permanent type) at bind
 *  time, else "0". Read via `.isPermanentCard` in a numeric ref (Lion Sash:
 *  "Exile target card from a graveyard. If it was a permanent card, put a
 *  +1/+1 counter on this permanent" — the "was" is exactly this last-known-
 *  info snapshot, mirroring SNAP_MANA_VALUE's own pre-move capture). A
 *  pre-#1311 snapshot has no slot here; the array read then yields
 *  `undefined`, `Number(undefined)` is `NaN`, and a `eq 1` comparison is
 *  false — treated as "not a permanent card", same fail-closed default every
 *  other missing-slot read uses. */
const SNAP_IS_PERMANENT_CARD = 6;
/** CR 608.2h (Minsc & Boo) — the snapshotted object's card TYPES, SUBTYPES and
 *  NAME at bind time, so a later Op can ask what the object WAS after it has
 *  left the battlefield. The graveyard is not a substitute: a sacrificed TOKEN
 *  ceases to exist as a state-based action (CR 704.5d) before a reflexive
 *  trigger ever resolves, so "if the sacrificed creature was a Hamster" MUST
 *  read last-known information — reading the graveyard silently fails for
 *  exactly the tokens these cards are built around (Boo). Stored
 *  `|`-joined (the store is `string[]`; `|` cannot appear in a type/subtype).
 *  A pre-existing snapshot has no slot here — readers see `undefined` and
 *  treat it as "no types / no subtypes / no name", the same fail-closed
 *  default every other missing-slot read uses. */
const SNAP_TYPES = 7;
const SNAP_SUBTYPES = 8;
const SNAP_NAME = 9;

/** Separator for the `|`-joined snapshot list slots. */
const SNAP_LIST_SEP = "|";

/** Reads a `|`-joined snapshot list slot back as an array (empty for a slot
 *  that predates the field, CR 608.2b fail-closed). */
function snapList(snap: string[] | undefined, slot: number): string[] {
    const raw = snap?.[slot];
    return raw ? raw.split(SNAP_LIST_SEP) : [];
}

/** A players-set `$each` binding (issue #807) is stored as the single-element
 *  `[playerId]` — distinguishable from a 4-slot object snapshot by the
 *  validator's family typing, never by sniffing the array. */
const PLAYER_BINDING_ID = 0;

/** Splits a `"$binding.property"` ref string into its parts, or `null` when
 *  the ref carries no property (`"$binding"` — the bare shape a PICKS ref
 *  uses) or is malformed. The static validator rejects position/shape
 *  mismatches long before this, so `null` here is a defensive skip. */
function parseRef(ref: string): { binding: string; property: string } | null {
    const dot = ref.indexOf(".");
    if (!ref.startsWith("$") || dot < 0) return null;
    return { binding: ref.slice(0, dot), property: ref.slice(dot + 1) };
}

/** True for a reserved `$event.<field>` ref string (ADR 0049, issue #865) —
 *  read at a trigger site, resolved live from the firing event rather than a
 *  stored binding. */
function isEventRef(ref: string): boolean {
    return ref.startsWith("$event.");
}

/** Resolves a `$event.<field>` ref (ADR 0049, issue #865) at a trigger site
 *  through the EVENT_FIELD_REGISTRY: looks the friendly field up for the FIRING
 *  event's type, flattens it to a single id via the row's `resolve`, and
 *  returns the id with its declared family. Returns undefined when there is no
 *  firing event (a spell / activated site — the validator already rejects this
 *  statically), the field is uncensused, or the event carries no such id
 *  (CR 608.2b — the reading Op then skips). */
function resolveEventRef(
    ctx: SpellContext,
    ref: string
): { family: EventFieldFamily; id: string } | undefined {
    const dot = ref.indexOf(".");
    if (dot < 0) return undefined;
    const field = ref.slice(dot + 1);
    const event = ctx.triggerEvent;
    if (!event) return undefined;
    const row = getEventFieldRow(event.type, field);
    if (!row) return undefined;
    // The resolving ability's OWN source is threaded in so a RELATIVE row can
    // flatten a field that has no meaning without knowing who is asking — the
    // CR 509.1h pair complement (`BLOCKERS_CONFIRMED.otherCombatant`, issue
    // #2762). Every absolute row ignores it.
    const id = row.resolve(event, ctx.sourceInstanceId, (instanceId) =>
        ctx.getOwnerId(instanceId) === undefined
            ? undefined
            : ctx.getPower({ type: "permanent", id: instanceId })
    );
    if (id === undefined) return undefined;
    return { family: row.family, id };
}

/** Reads a binding's stored value array from the stack item's persisted
 *  answer store, or undefined when the binding was never captured (its Op was
 *  skipped or its choice found no candidates — CR 608.2b, the reader skips
 *  too). Snapshot bindings were written by `bindSnapshot`; picks bindings are
 *  the `requestChoice` entry keyed by the binding name. */
function readBinding(ctx: SpellContext, name: string): string[] | undefined {
    return ctx.recallChoice(name) ?? readIteratedPicks(ctx, name);
}

/** Resolves an `EffectCardFilter.name` bare ref (issue #1085 / #1104) to a
 *  string. The referenced binding's first stored value is EITHER a `nameCard`
 *  Op's chosen NAME (issue #1085, a picks-family binding that stores the name
 *  string directly) OR a `choice` Op's chosen INSTANCE ID (issue #1104,
 *  Lobotomy's "the chosen card") — the two share the identical single-element
 *  `string[]` binding shape, distinguished only by what the earlier Op wrote.
 *  `ctx.getCardName` resolves an id to its live name by scanning every zone;
 *  a stored value that ISN'T a live instance id (the `nameCard` case — a
 *  plain name string never collides with a real id) simply misses that
 *  lookup and falls through unresolved, so the raw string is used as-is. One
 *  runtime path serves both binding shapes with no static discriminant. */
function resolveNameRef(ctx: SpellContext, ref: string): string | undefined {
    // CR 201.2 (issue #2065) — the reserved `$target<N>.name` ref: the LIVE
    // name of an announced target slot, readable with NO preceding bind
    // (Winnow's "another permanent with the same name"). `getCardName` reads
    // the instance's CURRENT definition id, which a copy effect overwrites
    // (`applyCopy`, gre/copy.ts) — so a Clone that has become a Grizzly Bears
    // is named Grizzly Bears here, exactly as it is on the other side of the
    // comparison (`getBattlefieldIds` resolves a `PermanentFilter.name`
    // through the same current-definition read). Fail-closed at every step:
    // a missing slot (the spell was cast with fewer targets), a PLAYER target
    // (CR 201.2 names objects, not players) and an unresolvable instance all
    // yield undefined, which the calling filter treats as "matches nothing"
    // (CR 608.2b) rather than "no name constraint".
    const slot = parseTargetNameRef(ref);
    if (slot !== null) {
        const target = ctx.targets[slot];
        if (!target || target.type === "player") return undefined;
        return ctx.getCardName(target.id);
    }
    // CR 608.2h (issue #2711) — `$<binding>.name`: the LAST-KNOWN name of an
    // object SNAPSHOT binding, read straight out of the snapshot's own
    // SNAP_NAME slot. Zone-free by construction, which is the whole point: by
    // the time "search that player's library for all cards with the same name
    // as that card" runs, THAT card has already been exiled out of the
    // graveyard the `forEach` selected it from (Haunting Echoes), and a
    // sacrificed token would not be findable in any zone at all (CR 704.5d).
    // A snapshot that predates the slot, and an uncaptured binding (its member
    // had already left, CR 608.2b), both read undefined — which the calling
    // filter treats as "matches nothing", never as "no name constraint".
    const snapBinding = parseSnapshotNameRef(ref);
    if (snapBinding !== null) {
        const snap = readBinding(ctx, snapBinding);
        const name = snap?.[SNAP_NAME];
        return name === undefined || name === "" ? undefined : name;
    }
    // Any OTHER property-path ref is not a name source. The static validator
    // rejects one before it can ship; this is its runtime twin, fail-closed so
    // a dotted ref can never fall through to `readBinding` (which would miss
    // and return undefined anyway, but by accident rather than by rule).
    if (ref.includes(".")) return undefined;
    const picked = readBinding(ctx, ref)?.[0];
    if (picked === undefined) return undefined;
    return ctx.getCardName(picked) ?? picked;
}

/** The names an `EffectCardFilter.name` accepts: one literal, or every name
 *  its ref reads. A bare picks binding holding SEVERAL cards reads each one's
 *  name — "all cards with the same name as a card exiled this way" is one
 *  search for every such name at once (CR 701.23h). Every other ref form reads
 *  the single name `resolveNameRef` gives. Undefined (the filter matches
 *  nothing) when the ref resolves to no name. */
function resolveFilterNames(
    ctx: SpellContext,
    name: string | EffectRef
): string[] | undefined {
    if (typeof name === "string") return [name];
    const { ref } = name;
    const bound =
        ref.includes(".") || parseTargetNameRef(ref) !== null
            ? undefined
            : readBinding(ctx, ref);
    if (bound === undefined || bound.length < 2) {
        const single = resolveNameRef(ctx, ref);
        return single === undefined ? undefined : [single];
    }
    const names = new Set<string>();
    for (let i = 0; i < bound.length; i++) {
        const resolved = ctx.getCardName(bound[i]) ?? bound[i];
        if (resolved !== "") names.add(resolved);
    }
    return names.size === 0 ? undefined : [...names];
}

/** The fixed `choiceId` an `optionChoice` Op (issue #849) hands to
 *  `requestOptionChoice`. It need not be author-supplied nor unique across Ops:
 *  `requestOptionChoice` folds the Op's checkpointed pre-order position
 *  (`resolutionStep`) into the stored key, so two `optionChoice` Ops in one
 *  script key their picks distinctly. Not a `$`-binding (the mode index is
 *  consumed inline, never read by a later `ref`), so it never collides with an
 *  author binding name. */
export const OPTION_CHOICE_ID = "optionChoiceMode";

/** The fixed `choiceId` of `addManaOfProducedType`'s type pick. */
const PRODUCED_TYPE_CHOICE_ID = "producedManaType";

/** The fixed `choiceId` of `removeAnyCounter`'s kind pick. */
const COUNTER_KIND_CHOICE_ID = "removedCounterKind";

/** CR 106.1b — the six types of mana, in the order a pick offers them. */
type ManaType = "W" | "U" | "B" | "R" | "G" | "C";
const MANA_TYPES: readonly ManaType[] = ["W", "U", "B", "R", "G", "C"];
const MANA_TYPE_LABELS: Record<ManaType, string> = {
    W: "White",
    U: "Blue",
    B: "Black",
    R: "Red",
    G: "Green",
    C: "Colorless",
};

/** CR 106.1b — the types of mana a firing PERMANENT_TAPPED event produced,
 *  in WUBRGC order; empty for any other event or a tap that produced none. */
function producedManaTypes(event: SpellContext["triggerEvent"]): ManaType[] {
    if (event?.type !== "PERMANENT_TAPPED") return [];
    const produced = event.manaProduced;
    if (produced === undefined) return [];
    return MANA_TYPES.filter((type) => (produced[type] ?? 0) > 0);
}

/** Set ONLY when `mode` is a genuine "protection from the colour of your
 *  choice" pick (CR 702.16a) — issue #2306 review finding 1. `EffectMode.color`
 *  is a UI RENDERING tag (`cards/types.ts`'s own doc: "so the frontend renders
 *  a ManaSymbol icon") set by BOTH `protectionColorModes` (protection —
 *  DODGE the opponent's colours) and `colorChoiceModes`/`COLOR_OPTIONS`
 *  ("becomes the colour of your choice" — a different, sometimes opposite,
 *  intent; out of scope per the issue). A bot heuristic keyed on the bare
 *  `color` tag steers BOTH families identically, which is backwards for the
 *  latter (measured: it picks the opponent's best-shown colour for a
 *  dodge-a-colour effect). So this derives INTENT structurally instead of
 *  trusting a flag a card author could mis-set: true only when the mode's own
 *  effects grant an ability that `parseProtectionFromColor` (`gre/protection.ts`
 *  — the issue's own named single authority for this parse) resolves back to
 *  this SAME colour. `colorChoiceModes` bodies are `setColor` Ops, never
 *  `grantAbility`, so they always return `undefined` here. */
function modeProtectionColor(mode: EffectMode): Color | undefined {
    if (!mode.color) return undefined;
    const effectList = mode.effects;
    for (let i = 0; i < effectList.length; i++) {
        const effect = effectList[i];
        if (
            effect.op === "grantAbility" &&
            effect.ability !== undefined &&
            parseProtectionFromColor(effect.ability) === mode.color
        ) {
            return mode.color;
        }
    }
    return undefined;
}

/** The ONE basic land type `mode` retypes a land to (CR 305.7), or
 *  `undefined`: derived from the mode's own body, never a flag an author sets.
 *  A body of anything but a single literal-subtype `setSubtype` is not a land
 *  retype this seam can read. */
function modeLandType(mode: EffectMode): string | undefined {
    if (mode.effects.length !== 1) return undefined;
    const effect = mode.effects[0]!;
    if (effect.op !== "setSubtype" || effect.family === "creature") {
        return undefined;
    }
    if (!Array.isArray(effect.subtypes) || effect.subtypes.length !== 1) {
        return undefined;
    }
    const subtype = effect.subtypes[0]!;
    return subtype in LAND_SUBTYPE_MANA ? subtype : undefined;
}

/** The fixed `choiceId` a `coinFlip` Op (issue #851) hands to
 *  `requestCoinFlip`. Like `OPTION_CHOICE_ID` it need not be unique across Ops:
 *  `requestCoinFlip` folds the Op's checkpointed pre-order position
 *  (`resolutionStep`) into the stored key (`${step}:${choiceId}`), so two
 *  coinFlip Ops in one script persist their drawn bits distinctly and each
 *  re-reads its own on a re-walk (no re-roll, CR 608.3 / ADR 0023). */
const COIN_FLIP_ID = "coinFlipOutcome";
const COIN_FLIP_SERIES_ID = "coinFlipSeriesOutcome";

/** The one-line consequence a series reveal previews (CR 705.2). Neutral
 *  between the seats and between cards: what winning or losing MEANS is the
 *  Oracle excerpt the overlay quotes above it. */
function seriesRealizedOutcome(flips: readonly FlipRecord[]): RealizedOutcome {
    const lost = flips.some((flip) => flip.outcome === "lose");
    return lost
        ? { face: "LOSE", consequence: "Not every flip was won." }
        : { face: "WIN", consequence: "Every flip was won." };
}

/** CR 608.2g (issue #1477) — the Cast / Decline options offered by the
 *  cast-during-resolution Op's "you may cast" prompt (an `option-pick`). */
const CAST_DECLINE_OPTIONS: { id: string; label: string }[] = [
    { id: "cast", label: "Cast" },
    { id: "decline", label: "Decline" },
];

/** CR 116.1 / 116.2a / 608.2g (issue #1961) — the offer used by EVERY branch of
 *  a play-during-resolution Op that can reach a land (`includesLand`): a land is
 *  PLAYED, never cast (CR 116.2a), and "play" also covers casting a spell
 *  (CR 116.1), so this one wording is accurate whichever branch is taken. That
 *  is the point: it must be IDENTICAL on both, see `OFFER_PROMPT` below. The
 *  option ID stays `"cast"` deliberately — it is the accept token the shared
 *  answer plumbing (`submitResolutionChoice`, the bot's `optionPickCandidates`)
 *  already understands, and inventing a second accept id would fork that
 *  plumbing for a label. */
const PLAY_DECLINE_OPTIONS: { id: string; label: string }[] = [
    { id: "cast", label: "Play" },
    { id: "decline", label: "Decline" },
];

/** CR 406.3 — the prompt text of the play-during-resolution offer, keyed by
 *  whether the grant can reach a land. `pendingChoices` crosses the wire
 *  UNREDACTED to both viewers and the non-chooser's client renders `prompt`
 *  verbatim ("Waiting for P1 — …"), so a land-flavoured prompt on the land
 *  branch and a cast-flavoured one on the spell branch would tell the opponent
 *  which branch was taken — i.e. whether the FACE-DOWN hideaway card is a land.
 *  A grant that can reach a land therefore uses ONE prompt and ONE option list
 *  for BOTH branches, so the branch actually taken is indistinguishable to any
 *  observer — and the prompt never names the card, for the same reason.
 *
 *  What the offer MAY carry (issue #3413) is a `subjectCardId` pin, and only
 *  because it is DERIVED rather than authored: `getPublicCardIdentity` hands
 *  back an id only for a card whose identity is already public, so a face-down
 *  hideaway card pins nothing and this rule is untouched. */
const OFFER_PROMPT = {
    play: "You may play the card. Play it or decline.",
    cast: "You may cast the card. Cast it or decline.",
} as const;

/** Issue #9982 — the question a "you may cast / play" offer asks. A card
 *  already public (the caller passes its name only then, CR 406.3) is named;
 *  `blockReason` says why "Cast" is not on offer (CR 601.2h / 601.2c). Without
 *  either it is the generic {@link OFFER_PROMPT} wording. */
function castOfferPrompt(
    verb: "play" | "cast",
    cardName: string | undefined,
    blockReason: "cost" | "target" | undefined
): string {
    if (cardName === undefined) return OFFER_PROMPT[verb];
    if (blockReason === "cost") {
        return `You may ${verb} ${cardName}, but you can't pay its cost right now.`;
    }
    if (blockReason === "target") {
        return `You may ${verb} ${cardName}, but it has no legal target.`;
    }
    return `You may ${verb} ${cardName}. ${verb === "cast" ? "Cast" : "Play"} it or decline.`;
}

/** CR 702.85a (issue #3216) — the picks binding the `cascade` Op writes the
 *  card its walk stopped on into, so `runCastDuringResolution` can name it with
 *  the ordinary `card: { ref }` shape instead of growing a cascade-specific
 *  selector. Scoped to the resolving stack item's own `collectedChoices`
 *  (`noteChoice`), so two cascade triggers resolving in the same turn never
 *  share it. */
const CASCADE_HIT_BINDING = "$cascadeHit";

/** CR 702.85a (issue #3216) — the sentinel the `cascade` Op persists when its
 *  walk reached the bottom of the library without a qualifying card. A real
 *  instance id never collides with it, and it exists because "no hit" has to be
 *  a REMEMBERED outcome: on a resume the walk is not re-run, so the absence of
 *  a hit must be readable back rather than re-derived. */
const CASCADE_NO_HIT = "#none";

/** The `cascade` Op's walk records, each suffixed with its checkpointed Op
 *  position: the exiled ids, and the hit (an id, or `CASCADE_NO_HIT`). */
const CASCADE_EXILED_KEY = "#cascadeExiled:";
const CASCADE_HIT_KEY = "#cascadeHit:";
/** The single-card resolve-time cast's offer (`option-pick`: "cast",
 *  "decline" or an announced face id). */
const CAST_DURING_RESOLUTION_OFFER_ID = "cdr:decide";
/** The `draw` Op's per-card progress marker, `#draw:<pos>:<i>` (an individual
 *  draw of a resized draw: `#draw:<pos>:<i>:<j>`, CR 121.2): `["done"]`, or
 *  `["done", <id>]` naming the card the draw made a miracle candidate. */
const DRAW_DONE_KEY = "#draw:";
/** An armed draw look's markers (CR 614.1a): `#draw-look:<key>` holds the
 *  looked-at window, `#draw-look-keep:<key>` the kept card's pick. */
const DRAW_LOOK_KEY = "#draw-look";

/**
 * CR 608.2 — the answers the INTERPRETER writes into a resolving item's
 * `collectedChoices` under keys no Effect Script declares: no binding
 * declaration types them, so a lowering that classifies an answer by its
 * declaring Op has nothing to read for these. The writer states the shape
 * here, beside the code that writes it, so a lowering never guesses it from a
 * value: `slots[i]` reads slot `i` — `scalar` (a marker, an option id) or
 * `object` (an instance id) — and the LAST entry reads every slot past the
 * list. A key this table does not match has no layout, and a lowering refuses
 * it by name. Each row is a key a resolution is SUSPENDED with: a cascade
 * stopped on its free-cast offer or past it on the cast card's announcement,
 * a choice raised after a draw in the same script.
 */
export const INTERNAL_ANSWER_KEYS: readonly {
    /** Matches the key's choice id (the part after `${step}:`). */
    pattern: RegExp;
    slots: readonly ("scalar" | "object")[];
}[] = [
    { pattern: positionalKey(CASCADE_EXILED_KEY), slots: ["object"] },
    { pattern: positionalKey(CASCADE_HIT_KEY), slots: ["object"] },
    { pattern: exactKey(CASCADE_HIT_BINDING), slots: ["object"] },
    { pattern: exactKey(CAST_DURING_RESOLUTION_OFFER_ID), slots: ["scalar"] },
    {
        pattern: new RegExp(`^${escapeKey(DRAW_DONE_KEY)}\\d+(?::\\d+)+$`),
        slots: ["scalar", "object"],
    },
    // CR 614.1a — an armed draw look's looked-at window and its keep pick
    // (`drawLookKeep`): library cards, all of them.
    {
        pattern: new RegExp(
            `^${escapeKey(DRAW_LOOK_KEY)}(?:-keep)?:\\d+(?::\\d+)+$`
        ),
        slots: ["object"],
    },
];

function escapeKey(key: string): string {
    return key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function exactKey(key: string): RegExp {
    return new RegExp(`^${escapeKey(key)}$`);
}

function positionalKey(prefix: string): RegExp {
    return new RegExp(`^${escapeKey(prefix)}\\d+$`);
}

/** One draw of the `draw` Op, keyed `<pos>:<i>` by its Op position and card
 *  index; an individual draw of a resized draw appends its own index
 *  (`<pos>:<i>:<j>`, CR 121.2). Replay-safe: the `#draw` marker
 *  records a committed draw, so a re-walk after a later draw suspended never
 *  commits it again. Returns "suspend" when a choice it raised is open.
 *
 *  CR 616.1 — a plan that survives a suspension is kept under its key: the
 *  replacement order that produced it was settled before the suspension
 *  (ADR 0190), and its answers are gone once the resolution suspends, so
 *  re-planning on the re-walk would ask the order again. That holds for a pay
 *  plan (`#draw-plan`) and for a resized draw (`#draw-resize`, its count and
 *  the count replacements it applied), whose individual draws each go back
 *  through the seam and can raise their own pay choice.
 *
 *  CR 702.94a — Miracle's reveal window is raised right after the card it
 *  concerns is drawn and before the next one is: the progress marker also
 *  records the card that draw made eligible, and a separate marker keeps a
 *  re-walk from revealing twice. */
function drawOneCard(
    ctx: SpellContext,
    playerId: string,
    key: string,
    requestedCount: number,
    applied?: readonly string[]
): "suspend" | undefined {
    const doneKey = `${DRAW_DONE_KEY}${key}`;
    let done = ctx.recallChoice(doneKey);
    if (done === undefined) {
        const drawnBefore = ctx.drawnThisTurnCount(playerId);
        const planKey = `#draw-plan:${key}`;
        const resizeKey = `#draw-resize:${key}`;
        const lookKey = `${DRAW_LOOK_KEY}:${key}`;
        const kept = ctx.recallChoice(planKey);
        const resized = ctx.recallChoice(resizeKey);
        const looked = ctx.recallChoice(lookKey);
        if (looked !== undefined)
            return drawLookKeep(ctx, playerId, key, looked, drawnBefore);
        const plan: DrawStepPlan =
            kept !== undefined
                ? {
                      kind: "may-pay-bin",
                      chooserId: kept[0],
                      life: Number(kept[1]),
                      revealedCardId: kept[2],
                  }
                : resized !== undefined
                  ? {
                        kind: "normal",
                        count: Number(resized[0]),
                        applied: resized.slice(1),
                    }
                  : ctx.planDraw(playerId, requestedCount, applied);
        if (plan.kind === "look-keep") {
            // CR 614.1a / 614.5 — the armed look applies: spent now, its
            // looked-at window kept for the re-walk after the keep prompt.
            const ids = ctx.spendDrawLook(playerId, plan);
            ctx.noteChoice(lookKey, ids);
            return drawLookKeep(ctx, playerId, key, ids, drawnBefore);
        }
        if (plan.kind === "normal" && plan.applied !== undefined) {
            // CR 121.2 — the resized draw is `count` individual draws, each
            // settled by the seam with the applied counts excluded.
            if (resized === undefined)
                ctx.noteChoice(resizeKey, [
                    String(plan.count),
                    ...plan.applied,
                ]);
            // CR 616.1f — on a probe, an open pick ends the walk: the draws
            // after it depend on its answer.
            const openBefore = ctx.probedReplacementPickCount();
            for (let j = 0; j < plan.count; j++) {
                if (ctx.probedReplacementPickCount() > openBefore) break;
                if (
                    drawOneCard(
                        ctx,
                        playerId,
                        `${key}:${j}`,
                        1,
                        plan.applied
                    ) === "suspend"
                )
                    return "suspend";
            }
            // A probe's early stop marks it done too: the probe's state is
            // discarded, and the live run walks every individual draw.
            ctx.noteChoice(doneKey, ["done"]);
            return undefined;
        }
        if (plan.kind === "may-pay-bin") {
            if (kept === undefined)
                ctx.noteChoice(planKey, [
                    plan.chooserId,
                    String(plan.life),
                    plan.revealedCardId,
                ]);
            const paid = ctx.requestMayPay({
                playerId: plan.chooserId,
                choiceId: `#draw-pay:${key}`,
                cost: { life: plan.life },
                prompt: `You may pay ${plan.life} life to put the revealed card into its owner's graveyard. Otherwise they draw it.`,
            });
            if (paid === undefined) return "suspend"; // enqueued — wait
            ctx.commitDraw(playerId, plan, paid);
        } else {
            ctx.commitDraw(playerId, plan);
        }
        const miracle = ctx.miracleRevealCandidate(playerId, drawnBefore);
        done = miracle === undefined ? ["done"] : ["done", miracle];
        ctx.noteChoice(doneKey, done);
    }
    const miracleCard = done[1];
    if (miracleCard === undefined) return undefined;
    const revealedKey = `#draw-miracle-done:${key}`;
    if (ctx.recallChoice(revealedKey) !== undefined) return undefined;
    const reveal = ctx.requestMiracleReveal({
        playerId,
        choiceId: `#draw-miracle:${key}`,
        cardInstanceId: miracleCard,
    });
    if (reveal === undefined) return "suspend"; // enqueued — wait
    if (reveal) ctx.revealForMiracle(playerId, miracleCard);
    ctx.noteChoice(revealedKey, [reveal ? "yes" : "no"]);
    return undefined;
}

/** CR 614.1a — the rest of the draw an armed look replaced (Aladdin's Lamp):
 *  the drawing player keeps one of the `looked` cards (a `draw-look-keep`
 *  pick, the resolution suspending on it), the others go to the bottom in a
 *  random order, then they draw. Marks the draw done and re-enters
 *  `drawOneCard` for its miracle window (CR 702.94a). */
function drawLookKeep(
    ctx: SpellContext,
    playerId: string,
    key: string,
    looked: readonly string[],
    drawnBefore: number
): "suspend" | undefined {
    let keptId: string | undefined;
    if (looked.length > 0) {
        const picked = ctx.requestChoice({
            playerId,
            choiceId: `${DRAW_LOOK_KEY}-keep:${key}`,
            kind: "draw-look-keep",
            zone: "library",
            zoneOwnerId: playerId,
            candidateIds: [...looked],
            count: 1,
            prompt: `Look at the top ${looked.length} card${looked.length === 1 ? "" : "s"} of your library. Keep one to draw; put the rest on the bottom in a random order.`,
        });
        if (picked === undefined) return "suspend"; // enqueued — wait
        keptId = picked[0];
    }
    ctx.commitDrawLookKeep(playerId, looked, keptId);
    const miracle = ctx.miracleRevealCandidate(playerId, drawnBefore);
    ctx.noteChoice(
        `${DRAW_DONE_KEY}${key}`,
        miracle === undefined ? ["done"] : ["done", miracle]
    );
    return drawOneCard(ctx, playerId, key, 1);
}

/** Boolean payload stored by a `mayPay` Op (issue #806): the single-element
 *  `["yes"]` / `["no"]` array `requestMayPay` persists (mirroring the may-pay
 *  Pending Choice answer). Read by an `if` binding predicate. */
const MAYPAY_YES = "yes";

/** The `offeredDraw` of a `mayPay` with its player and count resolved, or
 *  undefined when the offer is no draw (or names nobody). */
function resolveOfferedDraw(
    ctx: SpellContext,
    op: OpOf<"mayPay">,
    next: EffectOp | undefined
): { playerId: string; count: number } | undefined {
    const draw = offeredDraw(op, next);
    if (!draw) return undefined;
    const playerId = resolvePlayerRef(ctx, draw.player);
    const count = resolveValue(ctx, draw.count);
    if (playerId === undefined || count === undefined) return undefined;
    return { playerId, count };
}

/** What a `mayPay` is ABOUT: the battlefield permanent its firing event named
 *  that the branch it gates acts on ("you may exile IT", `$event.damageSource`).
 *  The instance id lights the board; the definition id names and pictures it,
 *  and is absent for a face-down permanent (CR 708.2: the prompt reaches both
 *  viewers). Undefined when the branch names no event object or the object has
 *  left the battlefield: the prompt then stands as it was. */
function mayPaySubject(
    ctx: SpellContext,
    op: OpOf<"mayPay">,
    next: EffectOp | undefined
): { subjectInstanceId: string; subjectCardId?: string } | undefined {
    if (next?.op !== "if") return undefined;
    const { predicate } = next;
    if (!("binding" in predicate) || predicate.binding !== op.bind)
        return undefined;
    const ref = firstEventObjectRef(next.then);
    if (ref === undefined) return undefined;
    const object = resolveObjectRef(ctx, { ref });
    if (object?.type !== "permanent") return undefined;
    // The first argument only names whose zone to read; a battlefield card
    // is looked up in every player's.
    const cardId = ctx.getPublicCardIdentity(
        ctx.apNapOrder()[0],
        object.id,
        "battlefield"
    );
    return {
        subjectInstanceId: object.id,
        ...(cardId !== undefined ? { subjectCardId: cardId } : {}),
    };
}

/** The declined / unpaid half of the boolean payload (see `MAYPAY_YES`),
 *  written by an Op that decides its own boolean (`forage`). */
const MAYPAY_NO = "no";

/** `forage`'s three pick ids (CR 701.61a): which half, then the graveyard
 *  cards or the Food. Folded with the Op's position by the request
 *  primitives, like `OPTION_CHOICE_ID`; never `$`-bindings. */
const FORAGE_HALF_ID = "forageHalf";
const FORAGE_EXILE_ID = "forageExile";
const FORAGE_SACRIFICE_ID = "forageSacrifice";
const FORAGE_DECLINE = "decline";

/** Reads a BOOLEAN binding (a `mayPay` outcome). Returns `undefined` when the
 *  binding was never captured (its Op was skipped — CR 608.2b), which the `if`
 *  predicate treats as "not true" (an unpaid may-pay). */
function readBoolBinding(ctx: SpellContext, name: string): boolean | undefined {
    const stored = readBinding(ctx, name);
    if (stored === undefined) return undefined;
    return stored[0] === MAYPAY_YES;
}

/** Reads a NUMERIC binding (CR 107.1b / 107.3f, issue #1701) — the amount a
 *  `payVariableMana` nomination paid. Returns `undefined` when the binding was
 *  never captured (its Op was skipped — CR 608.2b) or holds a payload of a
 *  different family (a boolean, a name, a picks list, an object snapshot), so a
 *  bare `ref` in a numeric position can never mis-read one of those as a
 *  number: the reading Op simply skips, exactly as for any missing ref. */
function readNumberBinding(
    ctx: SpellContext,
    name: string
): number | undefined {
    return readTaggedNumber(readBinding(ctx, name));
}

/** The cards among which a picks binding's ids are looked up: `sum` and
 *  `picksMatchFilter` share the zone vocabulary. `"discarded"` is the
 *  graveyard and then exile, because a replacement may have sent the discarded
 *  card there (CR 614.6 — madness, Rest in Peace). */
function boundCardZone(
    ctx: SpellContext,
    playerId: string,
    zone: EffectPicksZone | undefined
) {
    if (zone === "hand") return ctx.getHandCards(playerId);
    // CR 701.20b — a card revealed on top of a library is still in it.
    if (zone === "library") return ctx.getLibraryCards(playerId);
    const graveyard = ctx.getGraveyardCards(playerId);
    return zone === "discarded"
        ? [...graveyard, ...ctx.getExileCards(playerId)]
        : graveyard;
}

/** Applies a relational operator (CR 107 — number comparison). */
function compareNumbers(
    left: number,
    op: EffectComparisonOp,
    right: number
): boolean {
    switch (op) {
        case "eq":
            return left === right;
        case "ne":
            return left !== right;
        case "lt":
            return left < right;
        case "le":
            return left <= right;
        case "gt":
            return left > right;
        case "ge":
            return left >= right;
    }
}

/** Evaluates a PREDEFINED `if` predicate (ADR 0045, issue #806) — never an
 *  arbitrary expression. A binding predicate reads a boolean binding (a
 *  `mayPay` outcome), optionally negated; a comparison predicate resolves each
 *  numeric side (literal / ref / count) and applies the operator. An
 *  uncaptured boolean binding (its Op was skipped — CR 608.2b) reads as
 *  `false`; an unresolvable numeric operand (a ref whose binding was skipped)
 *  makes the comparison `false` — the branch is not taken, the script does as
 *  much as it can. */
function evalPredicate(ctx: SpellContext, pred: EffectPredicate): boolean {
    if ("binding" in pred) {
        return readBoolBinding(ctx, pred.binding) === true;
    }
    if ("not" in pred) {
        // `not` over a boolean binding: an uncaptured (undefined) binding is
        // "not true" → the negation is TRUE (the may-pay went unpaid, so the
        // "unless pays" consequence fires — CR 117.3a).
        return readBoolBinding(ctx, pred.not.binding) !== true;
    }
    // picksNonEmpty (issue #1287) — true iff the named `choice` Op's picks
    // binding was captured AND is nonempty. Reuses `resolvePicks` (the same
    // reader `discard`/`sacrifice`'s bare picks refs use): `undefined` for an
    // uncaptured binding (the choice skipped — zero candidates, CR 608.2b)
    // and a zero-length array for a captured-but-declined "you may" choice
    // both read as false — nothing was picked either way.
    if ("picksNonEmpty" in pred) {
        const picks = resolvePicks(ctx, pred.picksNonEmpty);
        return picks !== undefined && picks.length > 0;
    }
    // targetIsAnother (issue #1315, CR 702.165a) — object-identity comparison:
    // true iff the named target slot resolves to a PERMANENT whose instance id
    // differs from the resolving ability's source. A missing slot, a
    // non-permanent target (shouldn't occur for a creature-typed
    // targetRequirement, but CR 608.2b covers it defensively), or the target
    // BEING the source all read false — Backup's grant half only fires on a
    // genuinely different creature.
    if ("targetIsAnother" in pred) {
        const target = resolveTargetRef(ctx, pred.targetIsAnother);
        if (!target || target.type !== "permanent") return false;
        return target.id !== ctx.sourceInstanceId;
    }
    // picksMatchFilter (issue #1343) — true iff at least one picked card,
    // resolved via `player`'s graveyard (CR 701.9 — every discard lands
    // there), matches `filter`. Connive's "if you discarded a nonland card"
    // gate (CR 701.50, Ledger Shredder). Reuses the SAME `matchesCardFilter`
    // reader `choice`/`count` already share — no new filter grammar.
    // boundMatchesFilter (Minsc & Boo) — CR 608.2h: match the SNAPSHOT's
    // last-known characteristics, with no zone lookup at all. The zone-free
    // form is mandatory for a sacrificed token, which ceases to exist
    // (CR 704.5d) and is therefore never findable in a graveyard.
    if ("boundMatchesFilter" in pred) {
        const snap = resolvePicks(ctx, pred.boundMatchesFilter);
        if (!snap) return false;
        // "another Desert": `excludeSource` drops the snapshot of
        // the resolving ability's own source, compared by snapshot id.
        if (
            pred.filter.excludeSource === true &&
            snap[SNAP_ID] === ctx.sourceInstanceId
        )
            return false;
        return matchesCardFilter(
            ctx,
            {
                name: snap[SNAP_NAME],
                types: snapList(snap, SNAP_TYPES),
                subtypes: snapList(snap, SNAP_SUBTYPES),
                manaValue: Number(snap[SNAP_MANA_VALUE] ?? "0") || 0,
            },
            pred.filter
        );
    }
    if ("picksMatchFilter" in pred) {
        const picks = resolvePicks(ctx, pred.picksMatchFilter);
        if (!picks || picks.length === 0) return false;
        const playerId = resolvePlayerRef(ctx, pred.player);
        if (!playerId) return false;
        const cards = boundCardZone(ctx, playerId, pred.zone);
        return picks.some((id) => {
            const card = cards.find((c) => c.id === id);
            return (
                card !== undefined && matchesCardFilter(ctx, card, pred.filter)
            );
        });
    }
    // targetMatchesGraveyardFilter (issue #2385) — the ANNOUNCED-TARGET
    // sibling of `picksMatchFilter`: true iff the resolved object selector
    // names a card currently in `player`'s graveyard AND that card matches
    // `filter`. Reuses the SAME `getGraveyardCards` + `matchesCardFilter`
    // reader `picksMatchFilter` uses, just keyed by a target/object selector
    // (`targetRequirement: { zone: "graveyard" }`) instead of a `choice` Op's
    // picks binding.
    if ("targetMatchesGraveyardFilter" in pred) {
        const target = resolveObjectRef(ctx, pred.targetMatchesGraveyardFilter);
        if (!target) return false;
        const playerId = resolvePlayerRef(ctx, pred.player);
        if (!playerId) return false;
        const graveyardCards = ctx.getGraveyardCards(playerId);
        const card = graveyardCards.find((c) => c.id === target.id);
        return card !== undefined && matchesCardFilter(ctx, card, pred.filter);
    }
    // objectMatchesFilter (issue #1747) — the LIVE-object counterpart of
    // `boundMatchesFilter` (a CR 608.2h snapshot) and `picksMatchFilter` (a
    // graveyard lookup): true iff the referenced permanent is on the
    // battlefield RIGHT NOW and matches `filter`. Figure of Destiny's "If this
    // creature is a Spirit, it becomes …" needs exactly this — the subtype it
    // tests was granted by an EARLIER resolution, so neither a snapshot nor a
    // printed-definition read can see it. Evaluated by asking the live,
    // layer-materialised battlefield matcher (`getBattlefieldIds`, the same
    // reader every battlefield `choice`/`count`/`forEach` uses) whether the
    // instance is in the matching set, so a subtype/type/colour set by a
    // resolving effect counts exactly as a printed one does. Reads FALSE for a
    // gone or non-permanent object (CR 608.2b — the effect does as much as it
    // can).
    if ("objectMatchesFilter" in pred) {
        // CR 608.2h / 400.7 — OPT-IN (`lastKnown: true`): the resolving
        // ability's OWN source, once it has left the battlefield, answers with
        // its last known information ("if this creature isn't saddled" on a
        // Mount killed in response still reads the designation it had).
        // Opt-in because the default form doubles as a "the source is still
        // here" gate ("if you do" riders after a self-sacrifice or a
        // self-control-swap) that must read false once the source is gone. `sourceLkiMatchesFilter` is
        // `undefined` while the source never departed, and its departure
        // stamp also stops a same-id permanent that re-entered (a new object)
        // from answering for it.
        if (
            pred.lastKnown === true &&
            isSourceSelfRef(pred.objectMatchesFilter)
        ) {
            const lkiBase = toPermanentFilter(ctx, pred.filter);
            if (lkiBase === UNMATCHABLE_FILTER) return false;
            let lkiController: string | undefined;
            if (pred.controlledBy !== undefined) {
                lkiController = resolvePlayerRef(ctx, pred.controlledBy);
                if (!lkiController) return false;
            }
            const lki = ctx.sourceLkiMatchesFilter(
                lkiBase ?? {},
                lkiController
            );
            if (lki !== undefined) return lki;
        }
        const target = resolveObjectRef(ctx, pred.objectMatchesFilter);
        if (!target || target.type !== "permanent") return false;
        const base = toPermanentFilter(ctx, pred.filter);
        // CR 608.2b — an unresolvable dynamic constraint matches nothing, so
        // the predicate reads false (never "no constraint", which would make
        // the gate trivially true).
        if (base === UNMATCHABLE_FILTER) return false;
        const filter = {
            ...(base ?? {}),
            instanceIds: [target.id],
        };
        // CR 109.5 (issue #2388) — an optional CONTROLLER scope: "attached to
        // a creature you control". Narrows the scan to the one player instead
        // of every battlefield; an unresolvable player ref reads `false`
        // (CR 608.2b), the same fail-closed rule the unmatchable-filter guard
        // above applies, never "scan everyone".
        const scoped = pred.controlledBy;
        if (scoped !== undefined) {
            const pid = resolvePlayerRef(ctx, scoped);
            if (!pid) return false;
            return ctx.getBattlefieldIds(pid, filter).length > 0;
        }
        return ctx.allPlayerIds.some(
            (pid) => ctx.getBattlefieldIds(pid, filter).length > 0
        );
    }
    // sharesColor (issue #1955, CR 105.2 / 202.2) — true iff the two
    // referenced objects have at least one colour in common. Both sides read
    // through `ctx.getColors`, the layer-5 materialised colour (CR 613) — so
    // a permanent painted blue by Painter's Servant shares blue exactly as a
    // printed blue one does. A `spell` side reads the stack item's colours
    // (Jaded Response). A missing / gone side, or one that is neither a
    // permanent nor a spell, reads false (CR 608.2b), and so does a colourless side: colourless is the ABSENCE of
    // colour, so it shares nothing, not even with another colourless object.
    if ("sharesColor" in pred) {
        const a = resolveObjectRef(ctx, pred.sharesColor);
        const b = resolveObjectRef(ctx, pred.with);
        if (!a || !b) return false;
        const colorsA = ctx.getColors(a);
        if (colorsA.length === 0) return false;
        const colorsB = ctx.getColors(b);
        return colorsA.some((c) => colorsB.includes(c));
    }
    // sameColors (issue #3806, CR 105.2) — true iff the two referenced objects
    // are EXACTLY the same colours: neither is a colour the other isn't. The
    // set-equality sibling of `sharesColor` right above, reading the same
    // layer-5 materialised colours (CR 613.1e) through the same `ctx.getColors`
    // — Dead Ringers' "unless either one is a color the other isn't", inverted
    // into the gate that lets the destruction happen.
    //
    // Two COLOURLESS objects read TRUE here and FALSE above, and that
    // divergence is the rule, not an inconsistency: colourless shares no
    // colour with anything (CR 105.2c), yet neither colourless object is a
    // colour the other isn't. Dead Ringers destroys two colourless creatures.
    //
    // A missing / gone / non-permanent side reads false — CR 608.2b's "if part
    // of the effect requires information about an illegal target, it fails to
    // determine any such information", so with one Dead Ringers target gone
    // neither creature is destroyed.
    if ("sameColors" in pred) {
        const a = resolveObjectRef(ctx, pred.sameColors);
        const b = resolveObjectRef(ctx, pred.with);
        if (!a || !b) return false;
        const colorsA = ctx.getColors(a);
        const colorsB = ctx.getColors(b);
        if (colorsA.length !== colorsB.length) return false;
        return colorsA.every((c) => colorsB.includes(c));
    }
    // sharesMostCommonColor (issue #5409, CR 105.2) — true iff the
    // referenced permanent has a colour among the most common colours of ALL
    // permanents (ties count). The census is taken NOW, at resolution (CR
    // 608.2b), over live layer-5 colours (`ctx.getColors`, CR 613.1e), through
    // the same `tallyMostCommonColors` tie-break the continuous statics use.
    // Missing / gone / non-permanent object, colourless object (CR 105.2c) and
    // an empty census all read false.
    if ("sharesMostCommonColor" in pred) {
        const obj = resolveObjectRef(ctx, pred.sharesMostCommonColor);
        if (!obj || obj.type !== "permanent") return false;
        const ids = ctx.allPlayerIds.flatMap((pid) =>
            ctx.getBattlefieldIds(pid)
        );
        const mostCommon = tallyMostCommonColors(
            (color) =>
                ids.filter((id) =>
                    ctx.getColors({ type: "permanent", id }).includes(color)
                ).length
        );
        const colors = ctx.getColors(obj);
        return colors.some((c) => mostCommon.includes(c));
    }
    // hasCityBlessing (Ascend, CR 702.131b — issue #1460) — true iff the
    // resolved player holds the city's blessing designation. A pure
    // player-state read via the `hasCityBlessing` primitive (the monotonic
    // `GameState.cityBlessingIds` set); `false` for an unresolvable player ref.
    if ("hasCityBlessing" in pred) {
        const playerId = resolvePlayerRef(ctx, pred.hasCityBlessing);
        if (!playerId) return false;
        return ctx.hasCityBlessing(playerId);
    }
    // hasEnduringStory (Storied, CR 702.195b) — true iff the resolved player
    // has an enduring story; `false` for an unresolvable player ref.
    if ("hasEnduringStory" in pred) {
        const playerId = resolvePlayerRef(ctx, pred.hasEnduringStory);
        if (!playerId) return false;
        return ctx.hasEnduringStory(playerId);
    }
    // isActivePlayer (CR 102.1) — "if it's your turn": the active player is
    // the first of the APNAP order (CR 101.4). `false` for an unresolvable
    // player ref.
    if ("isActivePlayer" in pred) {
        const playerId = resolvePlayerRef(ctx, pred.isActivePlayer);
        return playerId !== undefined && ctx.apNapOrder()[0] === playerId;
    }
    // landEnteredThisTurn — Landfall, an ability word (CR 207.2c): true iff a
    // land entered the battlefield under the resolved player's control this
    // turn, even one that has since left it. A pure per-turn player-state read;
    // `false` for an unresolvable player ref.
    if ("landEnteredThisTurn" in pred) {
        const playerId = resolvePlayerRef(ctx, pred.landEnteredThisTurn);
        if (!playerId) return false;
        return ctx.hasLandEnteredThisTurn(playerId);
    }
    // castFromZone (issue #2097, Delayed Blast Fireball) — CR 601.2a: "if this
    // spell was cast from exile" reads the zone stamped on the stack item at
    // cast commit, never a mechanism flag. Not cast (ability/copy) -> false.
    if ("castFromZone" in pred) {
        return ctx.getCastFromZone() === pred.castFromZone;
    }
    // CR 601.2a — "If this spell was cast from anywhere other than your
    // hand": cast, and from another zone. Not cast (ability/copy, CR 707.10)
    // -> false, the same as `castFromZone`.
    if ("castNotFromZone" in pred) {
        const zone = ctx.getCastFromZone();
        return zone !== undefined && zone !== pred.castNotFromZone;
    }
    // CR 400.7d — "Then if you cast it from your hand": the cast the entry
    // that fired this ability recorded.
    if ("enteredCast" in pred) {
        const entry = ctx.triggerEvent;
        return (
            entry?.type === "PERMANENT_ENTERED" &&
            castProvenanceHolds(
                pred.enteredCast,
                castRecordOfEntry(entry),
                ctx.controller
            )
        );
    }
    // CR 702.99a — "If this spell is represented by a card".
    if ("spellRepresentedByCard" in pred) {
        return ctx.isSpellRepresentedByCard();
    }
    // costVictimMatchesFilter (issue #6503, Storm Elemental) — CR 608.2h: the
    // card an activation exiled or sacrificed as a cost is gone by resolution,
    // so match the stack item's last-known snapshot (CR 205.2a types, 205.4a
    // supertypes, subtypes, mana value, colours), never a zone. No snapshot
    // (CR 608.2b), or one predating the types fields -> false.
    if ("costVictimMatchesFilter" in pred) {
        const types = ctx.getAdditionalCostTypes();
        const mv = ctx.getAdditionalSacrificeMv();
        if (types === undefined || mv === undefined) return false;
        return matchesCardFilter(
            ctx,
            {
                types,
                subtypes: ctx.getAdditionalCostSubtypes() ?? [],
                supertypes: ctx.getAdditionalCostSupertypes() ?? [],
                colors: ctx.getAdditionalSacrificeColors(),
                manaValue: mv,
            },
            pred.costVictimMatchesFilter
        );
    }
    const left = resolveValue(ctx, pred.left);
    const right = resolveValue(ctx, pred.right);
    if (left === undefined || right === undefined) return false;
    return compareNumbers(left, pred.op, right);
}

/** CR 208.1 — the live powers of the creatures a player controls that `filter`
 *  matches; only creatures, whatever the filter says (CR 208.3: a noncreature
 *  has no power). `undefined` when `of` names no player. */
function creaturePowers(
    ctx: SpellContext,
    spec: EffectTotalPowerValue["totalPower"]
): number[] | undefined {
    const playerId = resolvePlayerRef(ctx, spec.of);
    if (playerId === undefined) return undefined;
    const filter = toPermanentFilter(ctx, spec.filter);
    if (filter === UNMATCHABLE_FILTER) return [];
    const creatures = new Set(
        ctx.getBattlefieldIds(playerId, { types: ["Creature"] })
    );
    return ctx
        .getBattlefieldIds(playerId, filter)
        .filter((id) => creatures.has(id))
        .map((id) => ctx.getPower({ type: "permanent", id }));
}

/** Resolves a numeric Op parameter (ADR 0045 value grammar): a literal, a
 *  `ref` reading a bound snapshot's power/toughness, a `count` of a selected
 *  set, the chosen-cost `X` (a thin skin over `ctx.getX()`,
 *  CR 107.3 / 601.2b), a `counters` count on a selected object
 *  (a thin skin over `ctx.getCounterCount`, CR 122.6), a `difference` or `plus` of two
 *  terminals, a terminal `scaled` by a fixed multiplier, a terminal `divide`d
 *  by a fixed divisor with explicit rounding, or — at a SIGNED value site (`EffectSignedValue`, today only
 *  `pump`'s power/toughness) — a `negate`-wrapped value (one
 *  unary sign flip, no other arithmetic). Returns `undefined` when a ref
 *  names a binding that was never captured, a selected object has left play
 *  (CR 608.2b), or the negated inner value is itself unresolvable — so the
 *  caller skips too. */
function resolveValue(
    ctx: SpellContext,
    value: EffectValue | EffectSignedValue
): number | undefined {
    if (typeof value === "number") return value;
    // negate (issue #926) — flips the sign of the wrapped value at read time.
    // Scoped to the SIGNED value grammar; `EffectValue` proper never carries
    // this key (the static validator, `isEffectValue`, rejects it), so this
    // branch only ever fires for a pump power/toughness or a `loseLife` amount.
    if ("negate" in value) {
        const inner = resolveValue(ctx, value.negate);
        return inner === undefined ? undefined : -inner;
    }
    if ("ref" in value) {
        // CR 400.7d / 608.2h — the X the source permanent was cast with. Read
        // off the source rather than a binding: `$source` is not seeded for a
        // source that left before this ability resolved, and the draw half of
        // "put X counters on him, then draw half X" still has to answer.
        if (value.ref === SOURCE_CHOSEN_X_ON_CAST_REF) {
            return ctx.getSourceChosenXOnCast();
        }
        // CR 400.7d — the amount of mana spent to cast the source, read off
        // the source for the reason the X above is.
        if (value.ref === SOURCE_MANA_SPENT_ON_CAST_REF) {
            return ctx.getSourceManaSpentOnCast();
        }
        // CR 120.3 — `{ ref: "$event.amount" }`: a censused NUMBER field of the
        // firing event ("you gain that much life"). Tried before the bindings
        // below because the `$event.` prefix is reserved and can never be a
        // binding name; a field of any other family reads `undefined` here, so
        // the Op skips (CR 608.2b) instead of turning an object id into NaN.
        if (isEventRef(value.ref)) {
            const event = resolveEventRef(ctx, value.ref);
            return event?.family === "number" ? Number(event.id) : undefined;
        }
        // CR 208.1 + CR 608.2h (issue #10361) — `{ ref: "$target<N>.power" }`
        // (or `.toughness`): the announced target's live stat as the Op resolves (Rabid Bite's
        // "deals damage equal to its power"). Reserved, so no binding can
        // shadow it; read before the binding store, which never holds it.
        const statRead = parseTargetStatRef(value.ref);
        if (statRead !== null) return announcedTargetStat(ctx, statRead);
        // CR 107.1b / 107.3f (issue #1701) — a BARE ref in a numeric position
        // reads a NUMERIC binding: the amount a `payVariableMana` nomination
        // paid (`count: { ref: "$paid" }`). Tried first because a bare ref has
        // no property to walk, and it was DEAD in this position before the
        // numeric binding family existed (`parseRef` yields no property, and
        // every branch below requires one), so nothing is displaced. The
        // payload tag is what makes it unambiguous — a boolean, a name or an
        // object snapshot bound under the same name reads `undefined` here and
        // the Op skips, rather than silently producing NaN.
        const numeric = readNumberBinding(ctx, value.ref);
        if (numeric !== undefined) return numeric;
        const parsed = parseRef(value.ref);
        if (!parsed) return undefined;
        const snap = readBinding(ctx, parsed.binding);
        // An EMPTY capture (a forEach member that already left, an empty pick)
        // has no characteristics to read: skip, never NaN.
        if (!snap || snap.length === 0) return undefined;
        if (parsed.property === "power") return Number(snap[SNAP_POWER]);
        if (parsed.property === "toughness") {
            return Number(snap[SNAP_TOUGHNESS]);
        }
        // manaValue (issue #680) — CR 202.3, e.g. Reanimate's "lose life
        // equal to that card's mana value".
        if (parsed.property === "manaValue") {
            return Number(snap[SNAP_MANA_VALUE]);
        }
        // isPermanentCard (issue #1311) — CR 205/110.1, "1"/"0" captured at
        // bind time (SNAP_IS_PERMANENT_CARD). A comparison predicate reads it
        // as `{ left: { ref: "$name.isPermanentCard" }, op: "eq", right: 1 }`
        // ("if it was a permanent card…", Lion Sash).
        if (parsed.property === "isPermanentCard") {
            return Number(snap[SNAP_IS_PERMANENT_CARD]);
        }
        return undefined;
    }
    // escaped (CR 702.138b, issue #695) — 1 if the referenced permanent escaped
    // (was cast from a graveyard via Escape), else 0. Powers "sacrifice it
    // unless it escaped" as a numeric comparison. `of` resolves through the same
    // resolveObjectRef path every object-acting Op uses; an unresolvable object
    // yields 0 (CR 608.2b — treated as not-escaped).
    if ("escaped" in value) {
        const target = resolveObjectRef(ctx, value.escaped.of);
        return target && ctx.isEscaped(target) ? 1 : 0;
    }
    // Chosen-cost X (CR 107.3, 601.2b) — the value announced for {X} at cast
    // time, read back off the stack item via getX(). One execution path, no
    // duplicated logic (ADR 0045, issue #852).
    if ("X" in value) return ctx.getX();
    // counters — the number of counters of a given type on a selected object
    // (CR 122.6, issue #1015), a thin skin over ctx.getCounterCount. `of`
    // resolves through the SAME resolveObjectRef path every object-acting Op
    // uses (announced slot / $source / $each); an undefined resolution (the
    // object left play — CR 608.2b) makes the value unresolvable, so the caller
    // skips exactly as it does for any other missing ref.
    if ("counters" in value) {
        if ("departed" in value.counters.of) {
            // CR 603.10a / 608.2h — the departed object's counters as it
            // last existed; no departure event, no number.
            const id = departedObjectId(ctx.triggerEvent);
            if (id === undefined) return undefined;
            return ctx.getCounterCount(
                { type: "permanent", id },
                value.counters.type
            );
        }
        const target = resolveObjectRef(ctx, value.counters.of);
        if (target) return ctx.getCounterCount(target, value.counters.type);
        // CR 608.2g LAST-KNOWN INFORMATION — a `$source` sacrificed as an
        // activation COST (Powder Keg #997, Icatian Moneychanger) has left the
        // battlefield by the time the ability resolves, so the battlefield-
        // scoped `resolveObjectRef` returns undefined. The resolving stack item
        // still snapshots the source's counters, so re-read the count through
        // `ctx.sourceInstanceId`: getCounterCount returns the pre-sacrifice
        // count ("Destroy each … with mana value equal to the number of fuse
        // counters on it" reads that count as last-known info).
        //
        // A source that left AFTER the ability went on the stack — activated or
        // triggered — answers from the item's departure-time `sourceLki` inside
        // getCounterCount (CR 608.2h).
        //
        // Scoped to `$source` only — an announced target or a `$each` member
        // that left play stays unresolvable (the Op is skipped, CR 608.2b).
        if ("ref" in value.counters.of && value.counters.of.ref === "$source") {
            return ctx.getCounterCount(
                { type: "permanent", id: ctx.sourceInstanceId },
                value.counters.type
            );
        }
        return undefined;
    }
    // kickerCount — how many times the resolving spell was kicked (CR 702.33 /
    // 702.33e), a thin skin over ctx.getKickerCount. Reads back off the stack
    // item; `> 0` in a comparison predicate is the "if this spell was kicked"
    // gate (Overload, Burst Lightning, Bloodchief's Thirst, Tear Asunder,
    // Consult the Star Charts). One execution path, no arithmetic.
    if ("kickerCount" in value) return ctx.getKickerCount();
    // spellKickerCount — the same tally read off a TARGETED spell's stack item
    // (CR 702.33d), so "counter target spell if it was kicked" checks the
    // condition as the instructions are followed (CR 608.2c) instead of
    // restricting what may be targeted. A slot that is not a spell still on
    // the stack is unresolvable (CR 608.2b): the comparison reads false.
    if ("spellKickerCount" in value) {
        const spell = resolveObjectRef(ctx, value.spellKickerCount.of);
        return spell ? ctx.getKickerCount(spell) : undefined;
    }
    // colorsSpentToCast (issue #7211) — how many distinct COLORS of mana were
    // spent to cast the resolving spell (CR 105.1: colorless never counts), the
    // number the Converge ability word (CR 207.2c) names. A thin skin over the
    // noted-mana record through the SAME counter Sunburst's entry tally uses
    // (CR 702.44a), so the two can never disagree. A copy carries no record
    // (CR 707.10), so it reads 0.
    if ("colorsSpentToCast" in value) {
        return distinctColorsSpent(ctx.getNotedManaSpent());
    }
    // additionalCostPaid — how many times the NAMED Kicker was paid (CR 702.33 /
    // 702.33e), a thin skin over ctx.getKickerPaidCount. The PER-KICKER sibling
    // of `kickerCount`: a card with two independently payable Kickers ("Kicker
    // {A} and/or {B}", the Planeshift Battlemage cycle) has one intervening-if
    // per Kicker, and a total cannot say WHICH was paid (ADR 0079). `>= 1` in a
    // comparison predicate is "this Kicker was paid". One execution path, no
    // arithmetic.
    if ("additionalCostPaid" in value) {
        return ctx.getKickerPaidCount(value.additionalCostPaid);
    }
    // manaValue — the mana value of a selected object (CR 202.3), a thin skin
    // over ctx.getManaValue. `of` resolves through the SAME resolveObjectRef
    // path every object-acting Op uses; an undefined resolution (the object
    // left play, CR 608.2b) makes the value unresolvable so the caller skips
    // (Overload's "destroy target artifact if its mana value is N or less").
    if ("manaValue" in value) {
        const of = value.manaValue.of;
        // CR 202.3e — a cast trigger's `$event.spell` is read on the stack,
        // where the X chosen for it counts.
        const target =
            resolveObjectRef(ctx, of) ??
            ("ref" in of ? resolveStackObjectRef(ctx, of) : undefined);
        return target ? ctx.getManaValue(target) : undefined;
    }
    // sum (CR 122 counting / CR 404, issue #3243) — the TOTAL of one
    // characteristic across the SET of cards a preceding Op bound, the
    // aggregate sibling of the single-object `manaValue` above. `of` is a bare
    // picks ref read through the SAME `resolvePicks` every other picks consumer
    // uses; the ids are looked up in `player`'s `zone` through the SAME
    // `boundCardZone` reader `picksMatchFilter` uses, and
    // `read` names the characteristic (CR 202.3 mana value, with {X} folded to
    // 0 outside the stack per CR 202.3e — the registry read already does that).
    //
    // An UNCAPTURED binding is 0, NOT undefined: "you mill X cards … and that
    // player loses life equal to the total mana value of those cards" with an
    // empty library milled nothing and costs 0 life — the clause resolved and
    // the impossible part was ignored (CR 101.3), and the sum over an empty
    // set is 0.
    // An unresolvable `player` IS undefined, so the consuming Op skips exactly
    // as it does for any other missing player ref. An id that has since left
    // the zone simply contributes nothing — the read is live rather than a
    // CR 608.2h snapshot replay, a deliberate deviation documented on the
    // type.
    if ("sum" in value) {
        const playerId = resolvePlayerRef(ctx, value.sum.player);
        if (!playerId) return undefined;
        const picks = resolvePicks(ctx, value.sum.of);
        if (!picks || picks.length === 0) return 0;
        // CR 701.20a — a card revealed from hand is still in the hand, so a
        // random-reveal binding is looked up there (CR 402); every other
        // picks binding names cards its Op left in the graveyard (CR 404).
        const cards: ReadonlyArray<{ id: string; manaValue: number }> =
            boundCardZone(ctx, playerId, value.sum.zone);
        let total = 0;
        for (let j = 0; j < picks.length; j++) {
            const id = picks[j];
            const card = cards.find((c) => c.id === id);
            // Indexed by `read` rather than hard-coded, so the
            // characteristic axis the type names is the one the runtime
            // actually reads and widening it stays a type-level change.
            if (card) total += card[value.sum.read];
        }
        return total;
    }
    // setSize (CR 107.3 / 118.12, issue #3244) — HOW MANY ids a picks-family
    // binding holds: the X of "you may tap X untapped Myr you control", which
    // is the number the player chose to pay with. Read through the SAME
    // `resolvePicks` every picks consumer uses. An UNCAPTURED binding (the
    // choice had no candidates and was skipped) is 0, exactly as `sum`'s is —
    // choosing nothing is X = 0, never an unresolvable value.
    if ("setSize" in value) {
        return resolvePicks(ctx, value.setSize.of)?.length ?? 0;
    }
    // boundCount (CR 608.2h / 701.23h) — how many iterations of a preceding
    // `forEach` captured the snapshot `of` names: "for each creature exiled
    // this way" read after the sweep. With `controller`, only the captures
    // whose LAST-KNOWN controller (or, with `owner`, OWNER) slot is that player — the exiled object is
    // gone, so the snapshot taken before it moved is the only source.
    if ("boundCount" in value) {
        const snapshots = readIteratedSnapshots(ctx, value.boundCount.of.ref);
        const { controller, owner } = value.boundCount;
        let rows = snapshots;
        if (controller !== undefined) {
            const playerId = resolvePlayerRef(ctx, controller);
            if (playerId === undefined) return 0;
            rows = rows.filter((row) => row[SNAP_CONTROLLER] === playerId);
        }
        // CR 108.3 — the owner slot, not the controller: a stolen permanent
        // returned to its owner's hand counts for the owner only.
        if (owner !== undefined) {
            const playerId = resolvePlayerRef(ctx, owner);
            if (playerId === undefined) return 0;
            rows = rows.filter((row) => row[SNAP_OWNER] === playerId);
        }
        return rows.length;
    }
    // sacrificed (CR 601.2f / 608.2h, issue #2375) — a characteristic of the
    // permanent SACRIFICED TO PAY this spell/ability's additional cost, read
    // as LAST KNOWN INFORMATION off the stack item's
    // `additionalSacrificeSnapshot` (the victim is already in the graveyard by
    // the time the ability resolves, so `manaValue`'s live-battlefield
    // `resolveObjectRef` cannot reach it). Thin skin over
    // ctx.getAdditionalSacrificeMv / ctx.getAdditionalSacrificePower — the
    // exact accessors Priest of Yawgmoth and Freyalise Supplicant read
    // imperatively. Undefined when no cost sacrifice was snapshotted, so the
    // consuming Op skips (CR 608.2b). `plus` is a fixed literal offset folded
    // in here (Broadside Bombardiers' "2 plus the sacrificed permanent's mana
    // value"), mirroring `domain`'s `times` — not arithmetic composition.
    if ("sacrificed" in value) {
        // CR 608.2h (issue #11071) — `of` names an EFFECT-time `sacrifice`
        // Op's snapshot instead of the cost snapshot ("Then you may sacrifice
        // a creature. If you do, … where X is 1 plus the sacrificed
        // creature's mana value"). Same slots the `$sac.<property>` ref reads;
        // an uncaptured or empty binding (nothing was sacrificed) is
        // undefined, so the consumer fails closed exactly like the cost form.
        if (value.sacrificed.of) {
            const snap = readBinding(ctx, value.sacrificed.of.ref);
            if (!snap || snap.length === 0) return undefined;
            const slot =
                value.sacrificed.read === "power"
                    ? SNAP_POWER
                    : value.sacrificed.read === "toughness"
                      ? SNAP_TOUGHNESS
                      : SNAP_MANA_VALUE;
            const read = Number(snap[slot]);
            if (!Number.isFinite(read)) return undefined;
            return read + (value.sacrificed.plus ?? 0);
        }
        const read =
            value.sacrificed.read === "power"
                ? ctx.getAdditionalSacrificePower()
                : value.sacrificed.read === "toughness"
                  ? ctx.getAdditionalSacrificeToughness()
                  : ctx.getAdditionalSacrificeMv();
        if (read === undefined) return undefined;
        return read + (value.sacrificed.plus ?? 0);
    }
    // domain — the Domain ability word (CR 702 preamble, issue #1066), a thin
    // skin over ctx.getDomain. `of` is a PLAYER selector (unlike counters'/
    // manaValue's object `of`) — resolved through the SAME resolvePlayerRef
    // path every player-scoped Op uses, so an announced-slot / `$each` /
    // relative player all work identically. Undefined when the player cannot
    // be resolved (CR 608.2b — Collapsing Borders' per-player upkeep trigger
    // reads the FIRING upkeep's player, not necessarily the controller).
    if ("domain" in value) {
        const playerId = resolvePlayerRef(ctx, value.domain.of);
        if (playerId === undefined) return undefined;
        return ctx.getDomain(playerId) * (value.domain.times ?? 1);
    }
    // devotion (CR 700.5, issue #2070) — a thin skin over ctx.getDevotion.
    // `of` is a PLAYER selector like domain's, resolved through the SAME
    // resolvePlayerRef path. `color` is a plain literal, no ref grammar of
    // its own. Undefined when the player cannot be resolved (CR 608.2b).
    if ("devotion" in value) {
        const playerId = resolvePlayerRef(ctx, value.devotion.of);
        if (playerId === undefined) return undefined;
        return ctx.getDevotion(playerId, value.devotion.color);
    }
    // abilityResolutionCount (CR 122 / 603.3, issue #1189) — how many times
    // the CURRENTLY RESOLVING triggered ability has resolved this turn,
    // counting this resolution, a thin skin over
    // ctx.getAbilityResolutionCount(). No `of` selector — it always reads
    // the resolving stack item's own tally (Omnath, Locus of Creation;
    // Scythecat Cub's escalating branches).
    if ("abilityResolutionCount" in value) {
        return ctx.getAbilityResolutionCount();
    }
    // lifeGainedThisTurn (CR 119.3, issue #1457) — total life a PLAYER has
    // gained so far this turn, a thin skin over ctx.getLifeGainedThisTurn.
    // `of` is a PLAYER selector (like domain's, unlike counters'/manaValue's
    // object `of`), resolved through the SAME resolvePlayerRef path. Undefined
    // when the player cannot be resolved (CR 608.2b). Powers the "if you
    // gained life this turn" retrospective predicate (Crested Sunmare).
    if ("lifeGainedThisTurn" in value) {
        const playerId = resolvePlayerRef(ctx, value.lifeGainedThisTurn.of);
        if (playerId === undefined) return undefined;
        return ctx.getLifeGainedThisTurn(playerId);
    }
    // lifeLostThisTurn (CR 119.3 / 119.4, issue #3237) — the exact twin of
    // lifeGainedThisTurn above, one direction over: total life a PLAYER has
    // LOST so far this turn, through the SAME resolvePlayerRef path. Powers
    // "draw a card for each opponent who lost life this turn" (Kaito, Bane of
    // Nightmares) as an `if` over the tally.
    if ("lifeLostThisTurn" in value) {
        const playerId = resolvePlayerRef(ctx, value.lifeLostThisTurn.of);
        if (playerId === undefined) return undefined;
        return ctx.getLifeLostThisTurn(playerId);
    }
    // cardsDrawnThisTurn (CR 121.1, issue #3240) — how many cards a PLAYER has
    // drawn so far this turn, a thin skin over ctx.getCardsDrawnThisTurn. The
    // exact twin of lifeGainedThisTurn above: `of` is a PLAYER selector
    // resolved through the SAME resolvePlayerRef path, undefined when the
    // player cannot be resolved (CR 608.2b). Powers the amount half of "the
    // number of cards you've drawn this turn minus one" (Proft's Eidetic
    // Memory) via `difference`; the card's own "more than one" gate is a
    // CR 603.4 intervening-if and never reaches here.
    if ("cardsDrawnThisTurn" in value) {
        const playerId = resolvePlayerRef(ctx, value.cardsDrawnThisTurn.of);
        if (playerId === undefined) return undefined;
        return ctx.getCardsDrawnThisTurn(playerId);
    }
    // spellsCastThisTurn (CR 601.2i / 202.2) — how many spells a PLAYER has
    // cast this turn, optionally only those of `colors`: the same PLAYER
    // selector path, undefined when the player cannot be resolved (CR 608.2b).
    if ("spellsCastThisTurn" in value) {
        const playerId = resolvePlayerRef(ctx, value.spellsCastThisTurn.of);
        if (playerId === undefined) return undefined;
        return ctx.getSpellsCastThisTurn(
            playerId,
            value.spellsCastThisTurn.colors
        );
    }
    // nontokenCreaturesToGraveyardThisTurn (CR 700.4) — nontoken creatures put into a PLAYER's graveyard from
    // the battlefield this turn, a thin skin over the per-owner tally. `of`
    // names the graveyard's owner (CR 404.1), resolved through the SAME
    // resolvePlayerRef path; undefined when it cannot be resolved (CR 608.2b).
    if ("nontokenCreaturesToGraveyardThisTurn" in value) {
        const playerId = resolvePlayerRef(
            ctx,
            value.nontokenCreaturesToGraveyardThisTurn.of
        );
        if (playerId === undefined) return undefined;
        return ctx.getNontokenCreaturesToGraveyardThisTurn(playerId);
    }
    // creaturesDiedUnderControlThisTurn (CR 700.4 + 603.10a) — creatures (tokens
    // included) that died under a PLAYER's control this turn, a thin skin over
    // the per-controller tally. `of` resolves through resolvePlayerRef;
    // undefined when it cannot be resolved (CR 608.2b).
    if ("creaturesDiedUnderControlThisTurn" in value) {
        const playerId = resolvePlayerRef(
            ctx,
            value.creaturesDiedUnderControlThisTurn.of
        );
        if (playerId === undefined) return undefined;
        return ctx.getCreaturesDiedUnderControlThisTurn(playerId);
    }
    // sacrificedThisTurn (CR 701.21a) — the permanents a PLAYER sacrificed
    // this turn, filtered by their last known type line (CR 608.2h). `of`
    // resolves through resolvePlayerRef (CR 608.2b).
    if ("sacrificedThisTurn" in value) {
        const playerId = resolvePlayerRef(ctx, value.sacrificedThisTurn.of);
        if (playerId === undefined) return undefined;
        return ctx
            .getSacrificedThisTurn(playerId)
            .filter(typeLineMatcher(value.sacrificedThisTurn)).length;
    }
    // creaturesExiledUnderControlThisTurn (CR 406.2 + 603.10a) — the exile
    // twin of the death tally above.
    if ("creaturesExiledUnderControlThisTurn" in value) {
        const playerId = resolvePlayerRef(
            ctx,
            value.creaturesExiledUnderControlThisTurn.of
        );
        if (playerId === undefined) return undefined;
        return ctx.getCreaturesExiledUnderControlThisTurn(playerId);
    }
    // opponentsAttackedThisCombat (CR 702.121a) — a thin skin over the declaration's record.
    // `of` is the attacking player, resolved through the SAME resolvePlayerRef
    // path; undefined when it cannot be resolved (CR 608.2b).
    if ("opponentsAttackedThisCombat" in value) {
        const playerId = resolvePlayerRef(
            ctx,
            value.opponentsAttackedThisCombat.of
        );
        if (playerId === undefined) return undefined;
        return ctx.getOpponentsAttackedThisCombat(playerId);
    }
    // greatestPower / totalPower (CR 208.1) — the largest, or the sum, of the
    // live powers among the creatures a PLAYER controls that `filter` matches
    // (`creaturePowers`). None reads 0; an unresolvable `of` is undefined
    // (CR 608.2b).
    if ("greatestPower" in value) {
        const powers = creaturePowers(ctx, value.greatestPower);
        if (powers === undefined) return undefined;
        return powers.length === 0 ? 0 : Math.max(...powers);
    }
    // greatestManaValue (CR 202.3 + CR 404.1) — the largest mana value among
    // the cards in a player's graveyard, read as the effect resolves; an empty
    // graveyard reads 0, an unresolvable `of` is undefined (CR 608.2b).
    if ("greatestManaValue" in value) {
        const playerId = resolvePlayerRef(ctx, value.greatestManaValue.of);
        if (playerId === undefined) return undefined;
        return ctx
            .getGraveyardCards(playerId)
            .reduce((max, card) => Math.max(max, card.manaValue), 0);
    }
    if ("totalPower" in value)
        return creaturePowers(ctx, value.totalPower)?.reduce(
            (sum, power) => sum + power,
            0
        );
    // speed (CR 702.179f) — a thin skin over the player's speed, 0 when the
    // player has none. `of` resolves through the SAME resolvePlayerRef path;
    // undefined when it cannot be resolved (CR 608.2b).
    if ("speed" in value) {
        const playerId = resolvePlayerRef(ctx, value.speed.of);
        if (playerId === undefined) return undefined;
        return ctx.getSpeed(playerId);
    }
    // lifeTotal (CR 119.1) — a thin skin over ctx.getLife. `of` resolves
    // through the SAME resolvePlayerRef path; undefined when it cannot be
    // resolved.
    if ("lifeTotal" in value) {
        const playerId = resolvePlayerRef(ctx, value.lifeTotal.of);
        if (playerId === undefined) return undefined;
        return ctx.getLife(playerId);
    }
    // unspentMana (CR 701.10f) — how much mana of one type is in the player's
    // pool, a thin skin over ctx.getUnspentMana. Undefined when the player
    // cannot be resolved (CR 608.2b).
    if ("unspentMana" in value) {
        const playerId = resolvePlayerRef(ctx, value.unspentMana.of);
        if (playerId === undefined) return undefined;
        return ctx.getUnspentMana(playerId, value.unspentMana.type);
    }
    // playerCounters (CR 122.1, issue #1969) — how many counters of one kind a
    // PLAYER has, a thin skin over ctx.getPlayerCounters. The PLAYER-scoped
    // sibling of `counters` above: `of` is a PLAYER selector resolved through
    // the SAME resolvePlayerRef path (like domain's / lifeGainedThisTurn's,
    // unlike counters'/manaValue's object `of`). Undefined when the player
    // cannot be resolved (CR 608.2b). No CR 608.2g last-known-information
    // fallback is needed or possible — a player never leaves a zone, so unlike
    // the object-scoped read this can never miss a sacrificed source.
    if ("playerCounters" in value) {
        const playerId = resolvePlayerRef(ctx, value.playerCounters.of);
        if (playerId === undefined) return undefined;
        return ctx.getPlayerCounters(playerId, value.playerCounters.type);
    }
    // difference (issue #2006) — `from` MINUS `minus`, the single arithmetic
    // member of the value grammar. Both operands are TERMINALS (a literal or a
    // `count`), so this cannot recurse into an expression tree; see
    // `EffectDifferenceValue` in `cards/types.ts` for what is deliberately not
    // generalized here.
    //
    // CR 107.1b — the result is SIGNED and may legitimately be negative ("a
    // game value can be less than zero"); the clamp belongs at the consuming
    // Op, every one of which already returns on `amount <= 0`. That is exactly
    // Dark Suspicions' Oracle ruling: a negative X loses no life and never
    // becomes a life gain.
    if ("difference" in value) {
        const from = resolveDifferenceTallyOperand(ctx, value.difference.from);
        const minus = resolveDifferenceTallyOperand(
            ctx,
            value.difference.minus
        );
        // An operand read off a binding that captured nothing leaves the value
        // undetermined, and the reading Op skips.
        if (from === undefined || minus === undefined) return undefined;
        return from - minus;
    }
    // plus (issue #12359) — `value` PLUS `add`, `difference`'s addition
    // counterpart ("2 plus the number of Lesson cards in your graveyard").
    // Both operands are terminals (a literal or a `count`), read through the
    // same `resolveDifferenceOperand`; a count whose player is gone reads 0,
    // never undefined. CR 107.1b: both operands are non-negative, so the sum
    // is too — no sign concern.
    if ("plus" in value) {
        return (
            resolveDifferenceOperand(ctx, value.plus.value) +
            resolveDifferenceOperand(ctx, value.plus.add)
        );
    }
    // scaled (issue #2366) — a fixed positive-integer multiplier times a
    // terminal value, the value grammar's multiplication counterpart to
    // `difference`'s subtraction. Unblocks Pest Infestation's "twice X". Both
    // the operand and the product are non-negative by construction (CR
    // 107.1b — see `EffectScaledValue`'s doc comment), so unlike `difference`
    // there is no sign concern here.
    if ("scaled" in value) {
        const base = resolveScaledOperand(ctx, value.scaled.value);
        return base === undefined ? undefined : base * value.scaled.times;
    }
    // divide (issue #2385) — a terminal divided by a fixed positive-integer
    // divisor, rounded per the mandatory `rounding` field (CR 107.1a). A
    // literal or `count` operand reads through `resolveDifferenceOperand`, whose
    // extra tally terminal the TYPE keeps unreachable from here; the one ref
    // the validator admits and a cost-`sacrificed` read (CR 608.2h) go
    // through their own `resolveValue` branches above — undefined (no
    // snapshot) skips the consuming Op (CR 608.2b).
    if ("divide" in value) {
        const operand = value.divide.value;
        const dividend =
            typeof operand === "object" &&
            ("ref" in operand || "sacrificed" in operand)
                ? resolveValue(ctx, operand)
                : resolveDifferenceOperand(ctx, operand);
        if (dividend === undefined) return undefined;
        const quotient = dividend / value.divide.by;
        return value.divide.rounding === "up"
            ? Math.ceil(quotient)
            : Math.floor(quotient);
    }
    return countSet(ctx, value.count);
}

/** A `difference` operand: {@link resolveDifferenceOperand}'s terminals, or a
 *  bound characteristic (`$sac.manaValue`) or a bound pick's mana value
 *  (`sum`), read the way the standalone value is; a ref whose binding
 *  captured nothing is `undefined`. */
function resolveDifferenceTallyOperand(
    ctx: SpellContext,
    operand: EffectDifferenceTallyOperand
): number | undefined {
    if (typeof operand === "object" && ("ref" in operand || "sum" in operand)) {
        return resolveValue(ctx, operand);
    }
    return resolveDifferenceOperand(ctx, operand);
}

/** One terminal operand of a `difference` value (issue #2006): a literal
 *  integer, a single `count` or a per-turn tally. A count that cannot resolve
 *  its player is already 0 in `countSet`, so a terminal never
 *  makes the whole difference unresolvable; only a ref operand can. */
function resolveDifferenceOperand(
    ctx: SpellContext,
    operand: Exclude<EffectDifferenceTallyOperand, EffectRef | EffectSumValue>
): number {
    if (typeof operand === "number") return operand;
    // CR 121.1 (issue #3240) — the one non-`count` terminal `difference`
    // accepts. Resolved through the SAME player path the standalone value
    // member uses; an unresolvable player reads 0 rather than poisoning the
    // whole subtraction with NaN (CR 608.2b — the effect treats a gone player
    // as having drawn nothing).
    if ("cardsDrawnThisTurn" in operand) {
        const playerId = resolvePlayerRef(ctx, operand.cardsDrawnThisTurn.of);
        return playerId === undefined ? 0 : ctx.getCardsDrawnThisTurn(playerId);
    }
    return countSet(ctx, operand.count);
}

/** One operand of a `scaled` value (issue #2366): a literal integer, a single
 *  `count`, or the chosen-cost `X` — `EffectDifferenceOperand` plus `X`, kept
 *  as a sibling type rather than a widening of it (see `EffectScaledOperand`'s
 *  doc comment in `cards/types.ts` for why `difference` stays X-free). `X` is
 *  read the same one way every other X site reads it (`ctx.getX()`); a count
 *  that cannot resolve its player is already 0 in `countSet` (CR 608.2b). */
/** CR 208.1 + CR 608.2h (issue #10361) — the live power or toughness of the
 *  object in announced target slot `slot`, or `undefined` when there is none to read:
 *  a slot the CR 608.2b legality gate blanked, a player target, or an object
 *  no longer on the battlefield (`getOwnerId` is battlefield-scoped). The
 *  reading Op then skips, never deals 0 from a guessed stat. */
function announcedTargetStat(
    ctx: SpellContext,
    { slot, stat }: { readonly slot: number; readonly stat: TargetStat }
): number | undefined {
    const target = ctx.targets[slot];
    if (!target || target.type !== "permanent") return undefined;
    if (ctx.getOwnerId(target.id) === undefined) return undefined;
    return stat === "power" ? ctx.getPower(target) : ctx.getToughness(target);
}

function resolveScaledOperand(
    ctx: SpellContext,
    operand: EffectScaledOperand
): number | undefined {
    if (typeof operand === "number") return operand;
    if ("X" in operand) return ctx.getX();
    // issue #3813 (ADR 0144) — a bare NUMERIC-binding ref ("two cards for
    // each flip"). An uncaptured binding stays `undefined`, so the reading Op
    // skips (CR 608.2b) rather than multiplying a missing count into 0.
    // CR 208.1 (issue #10361) — or the reserved `$target<N>.power`: "twice
    // its power" (Polliwallop) scales the announced target's live power.
    if ("ref" in operand) {
        const statRead = parseTargetStatRef(operand.ref);
        if (statRead !== null) return announcedTargetStat(ctx, statRead);
        return readNumberBinding(ctx, operand.ref);
    }
    // A bound set's size, 0 when uncaptured — `resolveValue`'s own branch.
    if ("setSize" in operand) return resolveValue(ctx, operand);
    return countSet(ctx, operand.count);
}

/** The explicit third outcome of mapping an `EffectCardFilter` onto a
 *  `PermanentFilter` (issue #2065): the filter carries a DYNAMIC constraint
 *  that resolved to nothing, so it matches NO permanent — as distinct from
 *  `undefined`, which means "no constraint, every permanent matches".
 *
 *  It exists because those two outcomes are otherwise indistinguishable in
 *  the `PermanentFilter` shape, and collapsing them is fail-OPEN: an
 *  unresolved name ref would widen "permanents named X" to "all permanents",
 *  the exact bug class the `any` mapping note below records. A sentinel in
 *  the return type makes every caller handle it or fail to compile. */
const UNMATCHABLE_FILTER = "unmatchable-filter" as const;

/** A `dealDamageToEach` half's controller scope as the primitive's
 *  controller-relative vocabulary (CR 109.5); `undefined` = both players'. */
function eachDamageControllerRelation(
    ref: EachDamagePlayerRef | undefined
): EachDamagePlayerScope | undefined {
    if (ref === undefined) return undefined;
    return ref === "controller" ? "you" : "opponents";
}

/** CR 609.7a (issue #5601) — maps a `pick-source` choice's `EffectCardFilter`
 *  onto the `DamageSourceFilter` its pool is read through. The validator
 *  admits only a literal `color` (one colour, or an array meaning "any of
 *  them") and `type`; anything else — a dynamic colour ref, a filter key the
 *  stack side has no reading for — is UNMATCHABLE here, never dropped (a
 *  dropped constraint would offer every source: fail-open). */
function toDamageSourceFilter(
    ctx: SpellContext,
    filter: EffectCardFilter | undefined
): DamageSourceFilter | undefined | typeof UNMATCHABLE_FILTER {
    if (!filter) return undefined;
    if (Object.keys(filter).some((key) => key !== "color" && key !== "type"))
        return UNMATCHABLE_FILTER;
    const { color, type } = filter;
    if (
        color !== undefined &&
        typeof color !== "string" &&
        !Array.isArray(color)
    )
        return UNMATCHABLE_FILTER;
    // CR 612 — the colour is a colour WORD of this ability's text, so a
    // text change (Sleight of Mind) re-points it.
    const colors =
        color === undefined
            ? undefined
            : (Array.isArray(color) ? color : [color]).map((c) =>
                  ctx.substituteColorWord(c)
              );
    return {
        ...(colors === undefined ? {} : { colors }),
        ...(type === undefined ? {} : { types: type }),
    };
}

/** Maps the JSON-pure `EffectCardFilter` onto the engine's `PermanentFilter`
 *  shape (shared by the `count` construct and the `choice` Op's battlefield
 *  candidates), resolving any dynamic (`{ ref }`) field against `ctx`.
 *  Returns UNMATCHABLE_FILTER when a dynamic field cannot resolve — see that
 *  constant. */
function toPermanentFilter(
    ctx: SpellContext,
    filter: EffectCardFilter | undefined
): PermanentFilter | undefined | typeof UNMATCHABLE_FILTER {
    if (!filter) return undefined;
    // CR 201.2 (issue #1085 / #2065) — a `name` that is a `{ ref }` is
    // resolved HERE, at the battlefield boundary, through the same
    // `resolveNameRef` the hidden-zone matcher uses. It used to be dropped
    // (`typeof filter.name === "string" ? … : undefined`), which is
    // fail-OPEN: a `PermanentFilter` with no `name` imposes no name
    // constraint, so "permanents named X" silently became "ALL permanents" at
    // every battlefield `count` / `choice` / `forEach` site. An unresolvable
    // ref (the naming Op was skipped, the target slot is gone — CR 608.2b)
    // now yields the explicit UNMATCHABLE_FILTER sentinel instead, which
    // every caller must handle as "nothing matches".
    // CR 105.2 (issue #3806) — the same boundary treatment `name` gets right
    // below, for the same reason: `color`'s dynamic
    // `{ sacrificed: { read: "colors" } }` form has to be resolved HERE, since
    // `PermanentFilter.colors` carries literal colours only. Dropping it would
    // be fail-OPEN (a `PermanentFilter` with no `colors` imposes no colour
    // constraint); an empty resolved set is the explicit UNMATCHABLE_FILTER
    // sentinel every caller already handles as "nothing matches".
    const colors = resolveFilterColors(ctx, filter.color);
    if (colors !== undefined && colors.length === 0) {
        return UNMATCHABLE_FILTER;
    }
    let name: string | undefined;
    if (filter.name !== undefined) {
        const names = resolveFilterNames(ctx, filter.name);
        if (names === undefined) return UNMATCHABLE_FILTER;
        // Several names: one clause per name, each the whole filter with that
        // literal name, ORed.
        if (names.length > 1) {
            const clauses = names
                .map((n) => toPermanentFilter(ctx, { ...filter, name: n }))
                .filter(
                    (clause): clause is PermanentFilter =>
                        clause !== UNMATCHABLE_FILTER && clause !== undefined
                );
            return clauses.length === 0 ? UNMATCHABLE_FILTER : { any: clauses };
        }
        name = names[0];
    }
    // issue #897 — the OR-across-fields clause list. A clause whose own name
    // ref is unresolvable matches nothing, so it drops OUT of the OR; an OR
    // left with no clauses matches nothing at all, i.e. the whole filter is
    // unmatchable.
    let any: PermanentFilter[] | undefined;
    if (filter.any !== undefined) {
        const clauses = filter.any
            .map((clause) => toPermanentFilter(ctx, clause))
            .filter(
                (clause): clause is PermanentFilter =>
                    clause !== UNMATCHABLE_FILTER && clause !== undefined
            );
        if (clauses.length === 0) return UNMATCHABLE_FILTER;
        any = clauses;
    }
    // CR 205.3 (issue #3721) — the same boundary treatment `name` and `color`
    // get right above: `PermanentFilter.subtypes` carries LITERALS only, so a
    // `{ ref }` subtype must be resolved here. Dropping it would be fail-OPEN
    // ("creatures of the chosen type" becoming "all creatures"), and an
    // unresolved ref resolves to the empty list, which matches nothing —
    // the UNMATCHABLE_FILTER sentinel, not a silently absent constraint.
    let subtypes = resolveFilterSubtypes(ctx, filter.subtype);
    if (subtypes !== undefined && subtypes.length === 0) {
        return UNMATCHABLE_FILTER;
    }
    // CR 205.3m (issue #6618) — "shares a creature type with <object>": the
    // referent's last-known creature types, ORed within `PermanentFilter.
    // subtypes`. Dropping it would be fail-OPEN (every creature); no shared
    // type is the UNMATCHABLE_FILTER sentinel. `PermanentFilter` has ONE
    // subtype slot, so a literal `subtype` beside it (an AND the slot cannot
    // express) is refused by the validator and fails closed here.
    if (filter.sharesCreatureTypeWith !== undefined) {
        const shared = resolveSharedCreatureTypes(
            ctx,
            filter.sharesCreatureTypeWith
        );
        if (shared.length === 0 || subtypes !== undefined) {
            return UNMATCHABLE_FILTER;
        }
        subtypes = shared;
    }
    // CR 202.3 — a dynamic `{ X: true }` bound has to be resolved HERE, since
    // `PermanentFilter` carries numbers only. An unresolvable one is the
    // UNMATCHABLE_FILTER sentinel (CR 608.2b), never an absent constraint.
    let manaValueAtMost: number | undefined;
    if (filter.manaValueAtMost !== undefined) {
        manaValueAtMost = resolveValue(ctx, filter.manaValueAtMost);
        if (manaValueAtMost === undefined) return UNMATCHABLE_FILTER;
    }
    let manaValueEquals: number | undefined;
    if (filter.manaValueEquals !== undefined) {
        manaValueEquals = resolveValue(ctx, filter.manaValueEquals);
        if (manaValueEquals === undefined) return UNMATCHABLE_FILTER;
    }
    return {
        types: filter.type,
        excludeTypes: filter.excludeType,
        // CR 105.2 — "nonwhite": dropping it would be fail-OPEN, the sweep
        // would hit every permanent.
        excludeColors: filter.excludeColor,
        manaValueAtMost,
        manaValueEquals,
        // CR 205.3 (issue #4557) — "non-Aura": dropping it here would be
        // fail-OPEN, the sweep would hit every enchantment.
        excludeSubtypes: filter.excludeSubtype,
        subtypes,
        supertypes: filter.supertype,
        excludeSupertypes: filter.excludeSupertype,
        colors,
        // CR 105.2b (issue #3837) — propagated so a `zone: "battlefield"`
        // selector reads the same bound the hidden-zone matcher does. Dropping
        // it here would be fail-OPEN, the bug class `name`'s note above
        // records: a `PermanentFilter` with no bound imposes none.
        colorCountAtLeast: filter.colorCountAtLeast,
        // CR 613.4 (issue #9480) — "a creature with power N or greater",
        // propagated 1:1; `getBattlefieldIds` supplies the EFFECTIVE power.
        // Dropping it here would be fail-OPEN: every creature would match.
        powerAtLeast: filter.powerAtLeast,
        // CR 613.4 — the ceiling twin, onto the same effective power.
        powerAtMost: filter.powerAtMost,
        // CR 613.4 — the toughness ceiling, onto the EFFECTIVE toughness.
        toughnessAtMost: filter.toughnessAtMost,
        isToken: filter.isToken,
        // CR 702 (issue #1097) — "with <keyword>" (Canopy Surge's "each
        // creature with flying"), propagated 1:1 onto
        // `PermanentFilter.requireAbility` (`convex/cards/filters.ts`), which
        // already reads the LIVE/materialized `staticAbilities` array — no
        // separate effective-abilities helper needed (see `EffectCardFilter.
        // hasAbility`'s own doc comment).
        requireAbility: filter.hasAbility,
        // CR 702.9a (issue #4310) — "without <keyword>" (Earthquake's "each
        // creature without flying"), the exclusion twin of `requireAbility`
        // right above. Dropping it here would be fail-OPEN: the sweep would
        // hit every creature.
        excludeAbility: filter.excludeAbility,
        // CR 400.7 (issue #1458) — "entered the battlefield this turn",
        // propagated 1:1 onto `PermanentFilter.enteredThisTurn`, mirroring
        // `isToken`'s own mapping exactly (battlefield-only, no hidden-zone
        // counterpart in `matchesCardFilter`).
        enteredThisTurn: filter.enteredThisTurn,
        // "…that they controlled since the beginning of the turn" (Keldon
        // Twilight) — propagated 1:1 onto
        // `PermanentFilter.controlledSinceTurnStart`, which reads the
        // `MatchablePermanent` flag every battlefield call site derives from
        // `hasControlledSinceTurnStart` (`gre/controlContinuity.ts`).
        // Battlefield-only, exactly like `enteredThisTurn` above; the Effect
        // Script validator only admits it at battlefield-guaranteed sites.
        controlledSinceTurnStart: filter.controlledSinceTurnStart,
        // CR 508.1 (issue #1097 — Tangle's "each attacking creature"),
        // propagated 1:1 onto `PermanentFilter.isAttacking`
        // (`convex/cards/filters.ts`), already read by combat-scoped choice
        // pickers — `CardInstanceState.isAttacking` is spread verbatim into
        // every `getBattlefieldIds` candidate, so no new engine read, only
        // this DSL filter surface.
        isAttacking: filter.isAttacking,
        // CR 110.5 / 701.26a (issue #3244) — "untapped Myr you control",
        // propagated 1:1 onto `PermanentFilter.tapped`, which the choice
        // candidate scan, the submit re-check and the client all already read
        // (Magnetic Mountain). Battlefield-only, exactly like `isAttacking`.
        tapped: filter.tapped,
        // CR 702.171b — the saddled designation, propagated 1:1 onto
        // `PermanentFilter.saddled`; `CardInstanceState.saddled` is spread into
        // every `getBattlefieldIds` candidate. Battlefield-only, exactly like
        // `tapped`.
        saddled: filter.saddled,
        // CR 702.185a — "was cast for its warp cost": the marker is spread
        // into every `getBattlefieldIds` candidate, exactly like `saddled`.
        warped: filter.warped,
        // CR 201.2 — a FIXED literal name, or the resolved value of a dynamic
        // `{ ref }` name (see the resolution block at the top of this
        // function; an unresolvable one never reaches here).
        name,
        // issue #897 — propagate the OR-across-fields clause list onto
        // `PermanentFilter.any` (`convex/cards/filters.ts`), recursing through
        // this same mapping for each clause. Without this, a filter carrying
        // ONLY `any` (no other field set) mapped to an all-undefined
        // `PermanentFilter` that `matchesPermanentFilter` treats as "no
        // constraint" — matching EVERY permanent (fail OPEN) at every
        // battlefield `choice`/`count`/`forEach` site.
        any,
        // issue #2373 — "another creature or an artifact" (Gut, True Soul
        // Zealot). Propagates onto `PermanentFilter.excludeInstanceIds`
        // (`convex/cards/filters.ts`), the SAME field `TargetRequirement.
        // excludeSource`/the `forEach` selector's own flag ultimately resolve
        // onto — this is the `choice` Op's route there, since a `choice`'s
        // `PermanentFilter` is checked at BOTH candidate-scan time
        // (`choiceCandidates` above) and submit-time legality, unlike
        // `forEach`'s post-hoc member-set drop.
        excludeInstanceIds: filter.excludeSource
            ? [ctx.sourceInstanceId]
            : undefined,
    };
}

/** Scans one player's battlefield through an `EffectCardFilter`, resolving its
 *  dynamic fields first. The shared shape for every call site that only needs
 *  the matching ids and treats an unmatchable filter as an empty set
 *  (CR 608.2b) — the fail-closed default, spelled once. */
function battlefieldIdsFor(
    ctx: SpellContext,
    playerId: string,
    filter: EffectCardFilter | undefined
): string[] {
    const resolved = toPermanentFilter(ctx, filter);
    if (resolved === UNMATCHABLE_FILTER) return [];
    return ctx.getBattlefieldIds(playerId, resolved);
}

/** Normalizes a possibly-array filter field to an array (an absent field
 *  stays absent — the caller treats that as "no constraint"). Mirrors
 *  `PermanentFilter`'s own `asArray` helper (issue #677 — OR-within-a-field
 *  semantics, e.g. a fetchland's "a Forest or Island card"). */
function asFilterArray<T>(value: T | T[] | undefined): T[] | undefined {
    if (value === undefined) return undefined;
    return Array.isArray(value) ? value : [value];
}

/** CR 701.17 (issue #7204) — mill `count`, then mill `count` again for as
 *  long as `repeatWhile` holds over the cards the LAST pass genuinely milled
 *  (Grindstone: "If two cards that share a color were milled this way, repeat
 *  this process"). Returns every pass's milled ids in mill order — all the
 *  cards "milled this way", which `mill.bind` / `bindAll` read. Terminates:
 *  each pass takes cards off the library, and a pass that milled fewer than
 *  two cannot share a colour. KNOWN DIVERGENCE (CR 701.17c): a card a CR 614
 *  replacement redirected to exile WAS milled, but `millCards` returns
 *  graveyard-reaching ids only, so it never counts toward the repeat — the
 *  `bindAll` gap of docs/findings/3243-milled-card-redirected-out-of-the-graveyard.md. */
function millPasses(
    ctx: SpellContext,
    playerId: string,
    count: number,
    repeatWhile: MillRepeatCondition | undefined
): string[] {
    const milled: string[] = [];
    for (;;) {
        const pass = ctx.millCards(playerId, count);
        milled.push(...pass);
        if (!millRepeatHolds(ctx, playerId, pass, repeatWhile)) return milled;
    }
}

function millRepeatHolds(
    ctx: SpellContext,
    playerId: string,
    pass: readonly string[],
    repeatWhile: MillRepeatCondition | undefined
): boolean {
    switch (repeatWhile) {
        case undefined:
            return false;
        case "sharedColor":
            return someTwoShareColor(ctx, playerId, pass);
        default: {
            const unhandled: never = repeatWhile;
            return unhandled;
        }
    }
}

/** CR 105.2 — true iff some two of `ids` (cards in `playerId`'s graveyard,
 *  read there per CR 701.17c) have a colour in common. A colourless card
 *  shares nothing, not even with another colourless card. */
function someTwoShareColor(
    ctx: SpellContext,
    playerId: string,
    ids: readonly string[]
): boolean {
    if (ids.length < 2) return false;
    const wanted = new Set(ids);
    const colorSets = ctx
        .getGraveyardCards(playerId)
        .filter((c) => wanted.has(c.id))
        .map((c) => c.colors);
    return colorSets.some((a, i) =>
        colorSets.slice(i + 1).some((b) => a.some((c) => b.includes(c)))
    );
}

/** CR 105.2 (issue #3806) — the colour set an `EffectCardFilter.color` names,
 *  for the literal AND the dynamic shape alike. `undefined` means the field
 *  was absent (NO constraint); an array — possibly EMPTY — means the field was
 *  present and these are its colours.
 *
 *  The dynamic `{ sacrificed: { read: "colors" } }` form reads the cost-
 *  sacrificed permanent's last-known colours off the stack item (CR 608.2h),
 *  the same snapshot `resolveValue`'s numeric `sacrificed` member reads. It
 *  collapses BOTH unresolvable edges — no snapshot at all, and a COLOURLESS
 *  victim (CR 105.2c) — to the EMPTY set, which every consumer treats as
 *  "matches nothing". That is the fail-CLOSED convention `manaValueAtMost`'s
 *  unresolvable dynamic ceiling uses; the fail-OPEN alternative (returning
 *  `undefined`, i.e. no constraint) would make Mind Extraction discard the
 *  target player's ENTIRE hand when it should discard nothing.
 *
 *  The `{ manaSpent: { read: "colors" } }` form (issue #5410) reads the
 *  colours of the mana noted on the activation's payment
 *  (`getNotedManaSpent`), under the same empty-set-on-nothing contract. */
function resolveFilterColors(
    ctx: SpellContext,
    value: EffectCardFilter["color"]
): Color[] | undefined {
    if (value === undefined) return undefined;
    if (typeof value === "string") return [value];
    if (Array.isArray(value)) return value;
    if ("manaSpent" in value) {
        // CR 602.2b / 105.1 (issue #5410) — the colours of the mana noted on
        // this activation's payment. {C} is not a colour, so a colourless-only
        // payment reads as the empty set: fail-closed, matches nothing.
        const spent = ctx.getNotedManaSpent();
        return COLORED_MANA_COLORS.filter((c) => (spent[c] ?? 0) > 0);
    }
    return ctx.getAdditionalSacrificeColors() ?? [];
}

/** Resolves an `EffectCardFilter.subtype` to the literal list the matchers
 *  compare against (issue #3721). A literal string or array passes through; a
 *  bare `{ ref: "$binding" }` names a `chooseCreatureType` Op's chosen-type
 *  binding (Tsabo's Decree's "all creature cards of THAT type") and is read
 *  out of the SAME `collectedChoices` store the Op wrote it to.
 *
 *  Fails CLOSED on an unresolvable ref — no binding, or an uncaptured one
 *  because the choosing Op was skipped (CR 101.3) — by yielding the EMPTY
 *  list, which every consumer treats as "matches nothing". The fail-OPEN
 *  alternative (returning `undefined`, i.e. no constraint) would make Tsabo's
 *  Decree discard the target player's whole hand and destroy every creature
 *  they control. Mirrors `resolveFilterColors`' contract exactly. */
function resolveFilterSubtypes(
    ctx: SpellContext,
    value: EffectCardFilter["subtype"]
): string[] | undefined {
    if (value === undefined) return undefined;
    if (typeof value === "string") return [value];
    if (Array.isArray(value)) return value;
    // CR 607.2d (issue #3809) — the reserved `$source.chosenSubtype`: the
    // type chosen as the source permanent entered (Brass Herald). Read off
    // the source, not the binding store; the same fail-closed empty list
    // when no choice was stored.
    if (value.ref === SOURCE_CHOSEN_SUBTYPE_REF) {
        const chosen = ctx.getChosenSubtypes();
        return chosen === undefined || chosen.length === 0 ? [] : [chosen[0]];
    }
    const stored = readBinding(ctx, value.ref);
    return stored === undefined || stored.length === 0 ? [] : [stored[0]];
}

/** CR 205.3m / 608.2h — the CREATURE types of the object an
 *  `EffectCardFilter.sharesCreatureTypeWith` selector names, as last known.
 *
 *  A snapshot binding is read out of its `SNAP_SUBTYPES` slot, which
 *  `bindSnapshot` filled BEFORE the object moved — zone-free, so a creature
 *  that died (or a token that ceased to exist, CR 704.5d) still answers. Every
 *  other selector (an announced slot, `$each`, `$event.<field>`) resolves to
 *  an object and reads `getCharacteristics`; a `graveyard-card` event field
 *  reads the card in its graveyard.
 *
 *  Returns the EMPTY list for every unresolvable edge — an uncaptured binding,
 *  a missing slot, a player, a referent with no creature type — which every
 *  consumer treats as "matches nothing" (fail CLOSED, never "no constraint"). */
function resolveSharedCreatureTypes(
    ctx: SpellContext,
    selector: EffectObjectSelector
): string[] {
    // CR 608.2h — an object still on the battlefield answers with its CURRENT
    // characteristics; only once it has left does the snapshot (last-known
    // information) stand in.
    let subtypes: readonly string[] | undefined;
    const target = resolveCharacteristicsTarget(ctx, selector);
    if (target?.type === "permanent") {
        subtypes = ctx.getCharacteristics(target)?.subtypes;
    } else if ("ref" in selector && !isEventRef(selector.ref)) {
        const snapSubtypes = readBinding(ctx, selector.ref)?.[SNAP_SUBTYPES];
        if (snapSubtypes !== undefined) {
            subtypes = snapSubtypes.split(SNAP_LIST_SEP);
        }
    }
    if (subtypes === undefined && target !== undefined) {
        subtypes = ctx.getCharacteristics(target)?.subtypes;
    }
    return (subtypes ?? []).filter((s) => CREATURE_SUBTYPES.has(s));
}

/** The object an `EffectObjectSelector` names for a characteristics read —
 *  `resolveObjectRef`, widened to the `$event` `graveyard-card` family whose
 *  referent is no longer on the battlefield (CR 400.7e). Never a player. */
function resolveCharacteristicsTarget(
    ctx: SpellContext,
    selector: EffectObjectSelector
): TargetSelection | undefined {
    if ("ref" in selector && isEventRef(selector.ref)) {
        const ev = resolveEventRef(ctx, selector.ref);
        if (ev?.family === "graveyard-card") {
            const owner = ctx.getGraveyardCardOwner(ev.id);
            return owner === undefined
                ? undefined
                : { type: "graveyard-card", id: ev.id, playerId: owner };
        }
    }
    const target = resolveObjectRef(ctx, selector);
    return target === undefined || target.type === "player"
        ? undefined
        : target;
}

/** Matches a hidden-zone card's registry-read characteristics (library /
 *  graveyard, via `getLibraryCards` / `getGraveyardCards`) against an
 *  `EffectCardFilter` (issue #677). Every present field is ANDed; an
 *  array-valued `type`/`subtype`/`color` matches on ANY member (OR within
 *  that field). `supertypes` / `colors` are optional on the card shape since
 *  `getGraveyardCards` doesn't carry supertypes — a filter naming a field the
 *  card shape lacks simply never matches (fail-closed, mirrors
 *  `FilterMatchContext.supertypesOf`'s fail-closed default). `ctx` (issue
 *  #898) resolves a DYNAMIC `manaValueAtMost` (`{ X: true }`, Green Sun's
 *  Zenith's "mana value X or less") via the same `resolveValue` every other
 *  `EffectValue` site uses — an unresolvable dynamic value fails the filter
 *  closed (nothing matches, CR 608.2b, rather than admitting every card). */
function matchesCardFilter(
    ctx: SpellContext,
    card: {
        name?: string;
        types: readonly string[];
        // CR 709.3a / 712.8c / 716.3a — the types of each spell the card can
        // be cast as, for `castFaceType`. Absent on a shape with no such
        // slot: fails CLOSED below.
        faceTypes?: readonly (readonly string[])[];
        subtypes: readonly string[];
        supertypes?: readonly string[];
        colors?: readonly string[];
        manaValue: number;
        counters?: Readonly<Record<string, number>>;
        // issue #1881 — full printed cost, for `manaCostEquals`'s exact
        // structural match. `undefined` for a card shape with no cost slot
        // (the CR 608.2h `boundMatchesFilter` snapshot) — fails CLOSED
        // below, never open.
        cost?: ManaCost;
        // CR 702.34a — printed or granted flashback, for `hasFlashback`.
        // Absent on a card shape with no such slot: fails CLOSED below.
        flashback?: boolean;
        // CR 208.1 — the card's power in its zone, for `powerAtMost`. Absent
        // on a shape with no such slot or a card with none: fails CLOSED.
        power?: number;
        // CR 208.1 — its toughness there, for `toughnessAtMost`, the same way.
        toughness?: number;
    },
    filter: EffectCardFilter
): boolean {
    // CR 122.6 (issue #1156) — "with a <type> counter on it" (Dauthi
    // Voidwalker's void counter). Fail-closed for a card shape that carries
    // no `counters` map (hand/library/graveyard snapshots) — 0 of any type.
    if (filter.hasCounter !== undefined) {
        const have = card.counters?.[filter.hasCounter.type] ?? 0;
        if (have < (filter.hasCounter.min ?? 1)) return false;
    }
    // CR 201.2 — exact printed-name match ("each other card named Accumulated
    // Knowledge"): a FIXED literal, or a bare `{ ref: "$binding" }`
    // naming EITHER a `nameCard` Op's chosen-name binding
    // (Desperate Research's "put all of them with THAT name into your
    // hand") OR a `choice` Op's picks binding — "all cards with
    // the same name as the CHOSEN CARD" (Lobotomy), where the earlier Op
    // bound the card itself, not just its name. `resolveNameRef` unifies both:
    // it treats the binding's first stored string as an instance id first
    // (`ctx.getCardName`), falling back to the raw string as a literal name
    // when that lookup misses — which is exactly what a `nameCard` binding's
    // stored NAME does (it's never a live instance id). Fail-closed when the
    // card shape carries no name, OR when the ref names an uncaptured binding
    // (the naming/choice Op was skipped, CR 608.2b).
    if (filter.name !== undefined) {
        const wanted = resolveFilterNames(ctx, filter.name);
        if (
            wanted === undefined ||
            card.name === undefined ||
            !wanted.includes(card.name)
        )
            return false;
    }
    // CR 709.3a / 712.8c / 716.3a — "an instant or sorcery spell" is asked of
    // each spell the card can be cast as, not of its printed type line.
    const castFaceTypes = asFilterArray(filter.castFaceType);
    if (
        castFaceTypes !== undefined &&
        !(card.faceTypes ?? []).some((face) =>
            face.some((t) => castFaceTypes.includes(t as CardType))
        )
    ) {
        return false;
    }
    const types = asFilterArray(filter.type);
    const excludeTypes = asFilterArray(filter.excludeType);
    // CR 205.3 (issue #3721) — literal subtypes, or a `chooseCreatureType`
    // binding's chosen one (Tsabo's Decree). An empty list from the dynamic
    // form matches nothing, the same fail-closed reading `color` takes.
    const subtypes = resolveFilterSubtypes(ctx, filter.subtype);
    // CR 205.3m (issue #6618) — "shares a creature type with <object>": at
    // least one of the referent's last-known creature types; none matches
    // nothing.
    if (filter.sharesCreatureTypeWith !== undefined) {
        const shared = resolveSharedCreatureTypes(
            ctx,
            filter.sharesCreatureTypeWith
        );
        if (!shared.some((s) => card.subtypes.includes(s))) return false;
    }
    // CR 105.2 (issue #3806) — literal colours, or the cost-sacrificed
    // permanent's last-known ones (Mind Extraction). An empty set from the
    // dynamic form matches nothing, which is the fail-closed reading.
    const colors = resolveFilterColors(ctx, filter.color);
    if (types !== undefined && !types.some((t) => card.types.includes(t))) {
        return false;
    }
    // issue #682 — the negative of `type` (Thoughtseize's "nonland card",
    // Duress's "noncreature, nonland card"). Mirrors `PermanentFilter`'s own
    // `excludeTypes` semantics: fails if the card has ANY listed type.
    if (
        excludeTypes !== undefined &&
        excludeTypes.some((t) => card.types.includes(t))
    ) {
        return false;
    }
    if (
        subtypes !== undefined &&
        !subtypes.some((s) => card.subtypes.includes(s))
    ) {
        return false;
    }
    // CR 205.3 (issue #4557) — the negative of `subtype`: fails if the card
    // has ANY listed subtype (Tranquil Domain's "non-Aura").
    const excludeSubtypes = asFilterArray(filter.excludeSubtype);
    if (
        excludeSubtypes !== undefined &&
        excludeSubtypes.some((s) => card.subtypes.includes(s))
    ) {
        return false;
    }
    if (
        filter.supertype !== undefined &&
        !(card.supertypes ?? []).includes(filter.supertype)
    ) {
        return false;
    }
    // issue #999 — the negative of `supertype` ("nonbasic land"): fails if the
    // card has ANY listed supertype. A hidden-zone card shape may carry no
    // supertypes (fail-open here — nothing to exclude), mirroring the
    // fail-closed `supertype` positive above.
    const excludeSupertypes = asFilterArray(filter.excludeSupertype);
    if (
        excludeSupertypes !== undefined &&
        excludeSupertypes.some((s) => (card.supertypes ?? []).includes(s))
    ) {
        return false;
    }
    if (
        colors !== undefined &&
        !colors.some((c) => (card.colors ?? []).includes(c))
    ) {
        return false;
    }
    // issue #1287 — the negative of `color` (Krovikan Sorcerer's "a NONBLACK
    // card"): fails if the card has ANY listed color. An uncolored card
    // (empty `colors`) always passes — nothing to exclude (CR 105.2a).
    const excludeColors = asFilterArray(filter.excludeColor);
    if (
        excludeColors !== undefined &&
        excludeColors.some((c) => (card.colors ?? []).includes(c))
    ) {
        return false;
    }
    // CR 105.2b (issue #3837) — "multicolored" is a COUNT of colors, not a
    // colour: Dragon Arch's "a multicolored creature card from your hand".
    // A card shape with no `colors` slot counts as colourless (CR 105.2c) and
    // fails CLOSED, mirroring `manaCostEquals`' missing-`cost` convention
    // rather than `excludeColor`'s nothing-to-exclude fail-open.
    if (
        filter.colorCountAtLeast !== undefined &&
        (card.colors ?? []).length < filter.colorCountAtLeast
    ) {
        return false;
    }
    // CR 613.4 (issue #9480) — effective power is battlefield live state; a
    // hidden-zone / snapshot card shape carries none, so the bound fails
    // CLOSED here (the validator already refuses it off the battlefield).
    if (filter.powerAtLeast !== undefined) return false;
    // CR 208.1 — "with power N or less": the power the card shape reports in
    // its zone; none (a noncreature, an uncomputed CDA) fails CLOSED.
    if (
        filter.powerAtMost !== undefined &&
        (card.power === undefined || card.power > filter.powerAtMost)
    ) {
        return false;
    }
    // CR 208.1 — "with toughness N or less", read like the power ceiling.
    if (
        filter.toughnessAtMost !== undefined &&
        (card.toughness === undefined ||
            card.toughness > filter.toughnessAtMost)
    ) {
        return false;
    }
    if (filter.manaValueAtMost !== undefined) {
        const ceiling = resolveValue(ctx, filter.manaValueAtMost);
        // An unresolvable dynamic ceiling (issue #898) fails closed — no
        // candidates, mirroring every other unresolvable-EffectValue skip
        // (CR 608.2b), rather than silently admitting every card.
        if (ceiling === undefined || card.manaValue > ceiling) return false;
    }
    // issue #1083 — exact mana-value match (Metathran Aerostat's "a creature
    // card with mana value X"), the sibling of `manaValueAtMost` above. Same
    // fail-closed convention for an unresolvable dynamic value.
    if (filter.manaValueEquals !== undefined) {
        const exact = resolveValue(ctx, filter.manaValueEquals);
        if (exact === undefined || card.manaValue !== exact) return false;
    }
    // CR 702.34a — "with flashback": the card has a flashback cost. A card
    // shape with no `flashback` slot fails CLOSED, never open.
    if (filter.hasFlashback === true && card.flashback !== true) return false;
    // issue #1881 (ADR 0078 decision 8) — exact structural MANA-COST match
    // (CR 202), distinct from `manaValueEquals` right above. A card shape
    // with no `cost` slot (the CR 608.2h snapshot) fails CLOSED — never
    // matches — the same convention `manaValueAtMost`/`manaValueEquals` use
    // for an unresolvable dynamic value. A single `ManaCost` clause or an OR
    // across a non-empty array of them (mirrors `type`/`subtype`/`color`'s
    // own OR-within-a-field array semantics, issue #677).
    if (filter.manaCostEquals !== undefined) {
        if (card.cost === undefined) return false;
        const clauses = Array.isArray(filter.manaCostEquals)
            ? filter.manaCostEquals
            : [filter.manaCostEquals];
        if (!clauses.some((clause) => manaCostsEqual(card.cost!, clause))) {
            return false;
        }
    }
    // issue #897 — OR ACROSS filter dimensions. Every other field above is
    // ANDed; `any` is the one disjunctive clause list this filter supports:
    // the card must match AT LEAST ONE of the clauses (Magda, Brazen
    // Outlaw's "an artifact or Dragon card" — `type: "Artifact"` OR
    // `subtype: "Dragon"`, two different fields, not the OR-WITHIN-a-field
    // arrays `type`/`subtype`/`color` already support). ANDed with every
    // other top-level field present alongside `any` (recursion through this
    // same function — each clause is itself a full AND-of-fields filter).
    if (
        filter.any !== undefined &&
        !filter.any.some((clause) => matchesCardFilter(ctx, card, clause))
    ) {
        return false;
    }
    return true;
}

/** Resolves a `divideIntoPiles` Op's `objects` selector (ADR 0053, pile
 *  division) to the concrete object-set ids plus the zone-pick shape
 *  `requestChoice`'s "divide-piles" kind needs to validate the divider's
 *  partition — mirrors `choiceCandidates`'s library/graveyard branches
 *  (issue #677/#680) and `selectForEachMembers`'s permanents branch (issue
 *  #807), but ALWAYS single-owner (every one of the six INV pile cards'
 *  object sets belongs to exactly one player). `library-top` additionally
 *  REVEALS the peeked cards (CR 701.20, Fact or Fiction) — a public reveal,
 *  not a private look, so it marks them known to ALL players rather than
 *  routing through the `libraryPeek` chooser-only exposure. Returns
 *  `undefined` when the owning player cannot be resolved (CR 608.2b). */
function resolvePileObjectSet(
    ctx: SpellContext,
    select: EffectPileObjectSelector
):
    | {
          ids: string[];
          zone: "battlefield" | "library" | "graveyard";
          zoneOwnerId: string;
          filter?: PermanentFilter;
      }
    | undefined {
    if (select.set === "permanents") {
        const zoneOwnerId = resolvePlayerRef(ctx, select.controller);
        if (zoneOwnerId === undefined) return undefined;
        const filter = toPermanentFilter(ctx, select.filter);
        // CR 608.2b — nothing can match, so the selector selects nothing.
        if (filter === UNMATCHABLE_FILTER) return undefined;
        return {
            ids: ctx.getBattlefieldIds(zoneOwnerId, filter),
            zone: "battlefield",
            zoneOwnerId,
            filter,
        };
    }
    if (select.set === "library-top") {
        const zoneOwnerId = resolvePlayerRef(ctx, select.player);
        if (zoneOwnerId === undefined) return undefined;
        const n = resolveValue(ctx, select.count);
        const count = n === undefined || n < 0 ? 0 : n;
        const ids = count === 0 ? [] : ctx.peekLibraryTop(zoneOwnerId, count);
        if (ids.length > 0) ctx.markKnownToAll(zoneOwnerId, ids);
        return { ids, zone: "library", zoneOwnerId };
    }
    // graveyard
    const zoneOwnerId = resolvePlayerRef(ctx, select.controller);
    if (zoneOwnerId === undefined) return undefined;
    const cards = ctx.getGraveyardCards(zoneOwnerId);
    const filter = select.filter;
    const ids = (
        filter ? cards.filter((c) => matchesCardFilter(ctx, c, filter)) : cards
    ).map((c) => c.id);
    return { ids, zone: "graveyard", zoneOwnerId };
}

/** CR 601.2c / 107.3 — a {@link TargetCountQuantity} evaluated at
 *  ANNOUNCEMENT, through the same `countSet` an Effect Script's `count` reads
 *  at resolution, so a quantity bounding a target count and the same quantity
 *  in an Op can never disagree. `ctx` is built over the announcement: its
 *  `targets` are the earlier groups' picks. The one caller is
 *  `resolveTargetRequirementCount` (`gre/state.ts`). */
export function evaluateTargetCountQuantity(
    ctx: SpellContext,
    quantity: TargetCountQuantity
): number {
    // CR 702.33e (issue #7210) — "up to X targets, where X is the number of
    // times he was kicked": the same `getKickerCount` read the `kickerCount`
    // value takes at resolution.
    if ("kickerCount" in quantity) return ctx.getKickerCount();
    return countSet(ctx, quantity.count);
}

/** Counts a declaratively-selected set of cards (ADR 0045 `count` construct,
 *  CR 122 counting). Returns 0 when the controlling player cannot be resolved. */
function countSet(ctx: SpellContext, spec: EffectCountSpec): number {
    // CR 122 — a fixed literal multiplier scales the counted cardinality
    // ("TWICE the number of nonbasic lands", Price of Progress, issue #999).
    // Not arithmetic composition (ADR 0045 frozen grammar): a constant baked
    // into the count, defaulting to 1. Applied AFTER the count so a 0 count
    // stays 0 (times * 0 = 0, still a no-op amount).
    const times = spec.times ?? 1;
    // CR 122 — "in all graveyards" (Accumulated Knowledge, issue #985): sum
    // each player's matching cards. `controller` is ignored in this mode.
    if (spec.acrossAllPlayers) {
        return (
            times *
            ctx.allPlayerIds.reduce(
                (sum, pid) => sum + countZoneForPlayer(ctx, pid, spec),
                0
            )
        );
    }
    // CR 122 — the SMALLEST per-player count (issue #783, Shelldock Isle's "if
    // a library has twenty or fewer cards in it"): `min(sizes) <= N` is exactly
    // "SOME player's zone has N or fewer cards", which is what the Oracle's
    // indefinite article ("a library") means. `controller` is ignored in this
    // mode, like the sum branch above.
    if (spec.smallestAcrossPlayers) {
        const sizes = ctx.allPlayerIds.map((pid) =>
            countZoneForPlayer(ctx, pid, spec)
        );
        // No players at all cannot happen in a live game; 0 keeps the read total.
        return times * (sizes.length > 0 ? Math.min(...sizes) : 0);
    }
    const playerId = resolvePlayerRef(ctx, spec.controller!);
    if (playerId === undefined) return 0;
    return times * countZoneForPlayer(ctx, playerId, spec);
}

/** How many cards sit in one of the four plain zones a whole-zone `moveZone`
 *  names, the count its `bindCount` records (issue #4302). Hand and
 *  library are hidden zones whose SIZE is public (CR 402.3 / CR 401.3), so this
 *  reads a cardinality and grants no knowledge. */
function movableZoneSize(
    ctx: SpellContext,
    playerId: string,
    zone: MovableZone
): number {
    switch (zone) {
        case "hand":
            return ctx.getHandSize(playerId);
        case "library":
            return ctx.getLibraryCards(playerId).length;
        case "graveyard":
            return ctx.getGraveyardCards(playerId).length;
        case "exile":
            return ctx.getExileCards(playerId).length;
    }
}

/** The instance ids currently in one player's plain zone — what a whole-zone
 *  `moveZone` is about to take, for its `faceDown` / `bindAll` (issue #3812). */
function movableZoneCardIds(
    ctx: SpellContext,
    playerId: string,
    zone: MovableZone
): string[] {
    switch (zone) {
        case "hand":
            return ctx.getHandIds(playerId);
        case "library":
            return ctx.getLibraryCards(playerId).map((c) => c.id);
        case "graveyard":
            return ctx.getGraveyardCards(playerId).map((c) => c.id);
        case "exile":
            return ctx.getExileCards(playerId).map((c) => c.id);
    }
}

/** Counts one player's matching cards in the spec's zone (CR 122). Shared by
 *  the single-player and `acrossAllPlayers` branches of `countSet`. */
function countZoneForPlayer(
    ctx: SpellContext,
    playerId: string,
    spec: EffectCountSpec
): number {
    if (spec.zone === "battlefield") {
        const filter = toPermanentFilter(ctx, spec.filter);
        // CR 608.2b / CR 122 — a filter that can match nothing counts 0. This
        // is the load-bearing branch for Winnow (issue #2065): an unresolvable
        // `$target0.name` must count ZERO permanents, not every permanent.
        if (filter === UNMATCHABLE_FILTER) return 0;
        return ctx.getBattlefieldIds(playerId, filter).length;
    }
    // library (CR 401, issue #783) — a pure CARDINALITY read. The library is a
    // hidden zone (CR 401.2) but its SIZE is public information every player may
    // count, so there is nothing to filter (the validator rejects a `filter`
    // here) and no knowledge is granted by asking.
    if (spec.zone === "library") {
        return ctx.getLibraryCards(playerId).length;
    }
    // hand (CR 402) — unfiltered, this is the library branch's
    // twin: the hand is hidden (CR 402.3) but its SIZE is public information
    // ("the number of cards in each player's hand" is known to all), so the
    // plain read grants no knowledge.
    //
    // FILTERED (CR 701.20a) — "the number of cards of that color
    // revealed this way" (Darigaaz, the Igniter). Reads the same registry-backed
    // characteristics the `discard { player, filter }` hand sweep
    // (Cabal Therapy) already matches on, through the SAME `matchesCardFilter`
    // used by the graveyard branch below; `getHandCards` carries name, types,
    // subtypes, supertypes, colors, manaValue and the printed cost, so every
    // filter field the validator admits on this zone is honestly readable. The
    // reveal that makes the count public is a separate Op the card runs first —
    // the grammar cannot express "only after a reveal", so it is the author's
    // obligation (see `isCountValue`). `countTypes` never reaches here: the
    // validator refuses it on this zone.
    if (spec.zone === "hand") {
        if (spec.filter === undefined) return ctx.getHandSize(playerId);
        const handFilter = spec.filter;
        return ctx
            .getHandCards(playerId)
            .filter((c) => matchesCardFilter(ctx, c, handFilter)).length;
    }
    // graveyard (CR 404) — filter by the shared card-filter matcher, mirroring
    // the battlefield branch. An absent filter imposes no constraint.
    // Subtype-scoped graveyard counts are legitimate ("for each Zombie in your
    // graveyard").
    const cards = ctx.getGraveyardCards(playerId);
    // CR 608.2h (issue #3807) — "each land card discarded this way" counts the
    // cards a preceding Op bound, not every matching card in the zone: the
    // batch is the narrowing, and `filter` then applies WITHIN it. An
    // uncaptured binding counts 0, the way `sum` sums 0 over the empty set.
    //
    // CR 701.9c draws the lookup's boundary, and it is not "the graveyard".
    // A discard whose destination a replacement effect redirected (Dauthi
    // Voidwalker, `mh2/black.cards.ts`) was STILL a discard, and the rule withholds
    // the card's characteristics only when the redirect puts it in a HIDDEN
    // zone without revealing it — in which case "all values of that card's
    // characteristics are considered to be undefined", so it matches no
    // filter and counts 0 on its own. Exile is face up by default (CR 406.3),
    // so a card exiled instead of binned is a land card discarded this way
    // and is counted. Reading exactly the two PUBLIC destinations is therefore the
    // CR-faithful lookup, not a widening: a redirect into a library is the
    // case the rule says reads as nothing, and this finds nothing there.
    if (spec.picks !== undefined) {
        const picks = resolvePicks(ctx, spec.picks);
        if (picks === undefined) return 0;
        const ids = new Set(picks);
        const batch = cards
            .filter((c) => ids.has(c.id))
            .concat(ctx.getExileCards(playerId).filter((c) => ids.has(c.id)));
        // `countTypes` never reaches here — the validator refuses it with
        // `picks` — so the cardinality is the whole answer.
        return spec.filter
            ? batch.filter((c) => matchesCardFilter(ctx, c, spec.filter!))
                  .length
            : batch.length;
    }
    const filtered = spec.filter
        ? cards.filter((c) => matchesCardFilter(ctx, c, spec.filter!))
        : cards;
    // Delirium (CR 702.D): count distinct card types instead of total cards
    // ("there are four or more card types among cards in your graveyard").
    if (spec.countTypes) return countGraveyardCardTypes(filtered);
    return filtered.length;
}

/** Resolves a player selector to a concrete player id, or undefined when the
 *  selector cannot be satisfied (a `{ target: n }` slot that is missing or
 *  was not chosen as a player, or a `{ ref }` whose binding was never
 *  captured — CR 608.2b, the Op is then skipped). */
function resolvePlayerRef(
    ctx: SpellContext,
    ref: EffectPlayerRef
): string | undefined {
    if (ref === "controller") return ctx.controller;
    if (ref === "opponent") return resolveOpponentOf(ctx, "controller");
    // `{ opponentOf: EffectPlayerRef }` (issue #1568) — the controller-
    // relative complement generalized to an ARBITRARY resolved player ref,
    // not just the resolving controller (plain `"opponent"` above is now
    // sugar for `{ opponentOf: "controller" }`, routed through the SAME
    // helper). Skipped (undefined) when the inner ref can't be resolved
    // (CR 608.2b) — e.g. `{ controllerOf: { target: n } }` with a missing
    // target slot.
    if ("opponentOf" in ref) return resolveOpponentOf(ctx, ref.opponentOf);
    if ("ref" in ref) {
        // `$event.<field>` player ref (ADR 0049, issue #865) — the firing
        // event's player id, flattened through the registry. Legal only at a
        // trigger site (validator-enforced); a wrong family here is a skip.
        if (isEventRef(ref.ref)) {
            const ev = resolveEventRef(ctx, ref.ref);
            return ev && ev.family === "player" ? ev.id : undefined;
        }
        const parsed = parseRef(ref.ref);
        if (!parsed) {
            // Bare `{ ref: "$each" }` in a player position (issue #807): the
            // current member of a players-set forEach, stored as the
            // single-element [playerId]. The static validator guarantees a
            // bare player ref names a player-family binding; an unscoped /
            // uncaptured lookup skips the Op (CR 608.2b).
            if (!ref.ref.startsWith("$") || ref.ref.includes(".")) {
                return undefined;
            }
            const bound = readBinding(ctx, ref.ref);
            if (!bound) return undefined;
            if (bound.length === 1) return bound[PLAYER_BINDING_ID];
            // CR 115.4 — a targets-set `$each` is a snapshot of the announced
            // target; it reads as a player only when that target is one (a
            // permanent member in a player position skips the Op).
            const id = bound[SNAP_ID];
            return id !== undefined && ctx.apNapOrder().includes(id)
                ? id
                : undefined;
        }
        const snap = readBinding(ctx, parsed.binding);
        if (!snap) return undefined;
        // `.owner` (issue #1106) reads the immutable CR 108.3 owner captured
        // at bind time — DISTINCT from `.controller`, which tracks whoever
        // currently controls the object (a control-magic effect can diverge
        // the two; Recoil's "that player discards" means the owner, CR
        // 400.7). A pre-#1106 snapshot has no SNAP_OWNER slot; the array read
        // then yields `undefined` and the Op skips (CR 608.2b), same as any
        // other uncaptured binding.
        if (parsed.property === "owner") return snap[SNAP_OWNER];
        return parsed.property === "controller"
            ? snap[SNAP_CONTROLLER]
            : undefined;
    }
    // `{ controllerOf: { target: n } }` (issue #806) — the controller of the
    // object in slot n (a spell's caster or a permanent's controller, CR
    // 109.5). Skipped when the slot is missing at resolution (CR 608.2b —
    // the target was already illegal at the legality check).
    //
    // DELIBERATE DIVERGENCE, issue #2287. The slot can also be PRESENT while
    // the object it names has left the zone this lookup reads, because an
    // EARLIER Op in this same script destroyed, exiled or bounced it
    // ("Destroy target artifact… THAT PLAYER may search…"). That object was
    // never an illegal target, so CR 608.2b does not govern it: CR 608.2h
    // does, and it says the effect "uses the object's last known
    // information" — i.e. the clause SHOULD happen, against the controller
    // the object had when it left (see also CR 113.7a). This ref cannot do
    // that: it reads a live zone and the engine keeps no last-known-controller
    // table to fall back on, so it degrades to a skip.
    //
    // A skip is the LESSER of the two available wrongs — the alternative,
    // shipped until #2287, was to raise, and inside a Convex mutation a raise
    // is a rolled-back transaction and a stuck game rather than a missing
    // clause. The CR-correct expression of "that player" IS available in the
    // DSL and is what a card must use: the snapshot idiom, `bind` the object
    // before the removal and read `{ ref: "$x.controller" }`, which is exactly
    // CR 608.2h last known information. For a SPELL slot, which is not
    // bindable, the equivalent is to order the reading Op before the removing
    // one (Undermine, `sets/inv/multicolor.cards.ts`).
    if ("controllerOf" in ref) {
        const target = ctx.targets[ref.controllerOf.target];
        return target ? ctx.findController(target) : undefined;
    }
    // `{ ownerOf: { target: n } }` (issue #3242) — CR 108.3 "its owner". A
    // permanent is read off the battlefield, so a departed one skips; a card
    // in a graveyard or hand is owned by the owner of the zone it was chosen
    // in (CR 404.1 / 400.3), which the selection carries as `playerId`. A
    // player slot skips.
    if ("ownerOf" in ref) {
        const target = ctx.targets[ref.ownerOf.target];
        if (!target) return undefined;
        if (target.type === "permanent") return ctx.getOwnerId(target.id);
        return target.type === "graveyard-card" || target.type === "hand-card"
            ? target.playerId
            : undefined;
    }
    const target = ctx.targets[ref.target];
    return target && target.type === "player" ? target.id : undefined;
}

/** Resolves a `moveZone` library position (issue #3242, `EffectLibraryPosition`)
 *  to the 1-based slot `putIntoLibraryFromBattlefield` takes, or `"bottom"`.
 *  Omitted is the top. `{ beneathTop: N }` keeps N cards above the card, so it
 *  is slot N + 1 — X = 0 is the top (the official Unexpectedly Absent ruling).
 *  A value below the top clamps to it; a slot past the end clamps to the
 *  bottom in the primitive. Undefined when the value cannot resolve (CR
 *  608.2b), which skips the move. */
function resolveLibraryPosition(
    ctx: SpellContext,
    position: EffectLibraryPosition | undefined
): number | "bottom" | undefined {
    if (position === undefined) return 1;
    if (position === "bottom") return "bottom";
    if (typeof position === "object" && "beneathTop" in position) {
        const above = resolveValue(ctx, position.beneathTop);
        return above === undefined ? undefined : Math.max(0, above) + 1;
    }
    const slot = resolveValue(ctx, position);
    return slot === undefined ? undefined : Math.max(1, slot);
}

/** The controller-relative complement of an ARBITRARY resolved player ref
 *  (issue #1568) — resolves `ref`, then returns "the other" player. CR 102.2
 *  — two-player games: TWO-PLAYER SCOPE ONLY (CLAUDE.md § Out of Scope, no
 *  3+ player multiplayer). Solo games model two seats, so this holds there
 *  too. Undefined when `ref` itself can't be resolved (CR 608.2b) — no base
 *  player means no complement either. */
function resolveOpponentOf(
    ctx: SpellContext,
    ref: EffectPlayerRef
): string | undefined {
    const base = resolvePlayerRef(ctx, ref);
    if (base === undefined) return undefined;
    return ctx.allPlayerIds.find((id) => id !== base);
}

/** Resolves an object selector to the announced TargetSelection, or
 *  undefined when the slot is missing (illegal / removed at resolution —
 *  CR 608.2b, the Op is then skipped). */
function resolveTargetRef(
    ctx: SpellContext,
    ref: EffectTargetRef
): TargetSelection | undefined {
    return ctx.targets[ref.target];
}

/** Resolves an `$event` STACK-OBJECT ref (issue #3206) to a `"spell"`
 *  TargetSelection — the spell a `SPELL_CAST` trigger fired on. Its own
 *  resolver rather than a branch of `resolveObjectRef`, because that function's
 *  whole contract is a BATTLEFIELD-presence recheck (`getOwnerId`), which
 *  rejects every stack object by construction. Presence on the STACK is the
 *  right question here and it is asked once, inside `SpellContext.counter`
 *  (CR 608.2b) — see `EventFieldRow.family`.
 *
 *  Undefined when the ref is not an `$event` ref, names a field of another
 *  family, or the event carries no such id — the reading Op then skips. */
function resolveStackObjectRef(
    ctx: SpellContext,
    ref: EffectRef
): TargetSelection | undefined {
    if (!isEventRef(ref.ref)) return undefined;
    const ev = resolveEventRef(ctx, ref.ref);
    if (!ev || ev.family !== "stack-object") return undefined;
    return { type: "spell", id: ev.id };
}

/** CR 608.2b — resolves a snapshot binding of a SPELL (a `forEach { set:
 *  "targets", zone: "stack" }` `$each`) to its stack object, while that spell
 *  is still on the stack. Undefined once it left, so the reading Op skips. */
function resolveSpellSnapshotRef(
    ctx: SpellContext,
    ref: EffectRef
): TargetSelection | undefined {
    if (!ref.ref.startsWith("$") || ref.ref.includes(".")) return undefined;
    const id = readBinding(ctx, ref.ref)?.[SNAP_ID];
    if (!id) return undefined;
    const spell = { type: "spell" as const, id };
    return ctx.findController(spell) !== undefined ? spell : undefined;
}

/** CR 614.9 (issue #3810) — resolves either end of a `redirectDamage` shield:
 *  an object selector (an announced slot, `$source`, a `forEach` `$each`) or a
 *  relative player. Mirrors the recipient branch `preventDamage`'s `"next-n"`
 *  mode already runs, so a `type: "any"` announced slot lands as a player or a
 *  permanent indifferently, and returns undefined on a resolution the Op
 *  should skip (CR 608.2b). */
function resolveRedirectEnd(
    ctx: SpellContext,
    ref: EffectObjectSelector | { player: EffectPlayerRef }
): TargetSelection | undefined {
    if ("player" in ref) {
        const playerId = resolvePlayerRef(ctx, ref.player);
        return playerId === undefined
            ? undefined
            : { type: "player", id: playerId };
    }
    return resolveObjectRef(ctx, ref);
}

/** CR 701.3a/701.3b / 301.5c (issue #3248) — may `attachment` legally be
 *  attached to `host`? Read off LIVE characteristics (CR 613 layer 4). An
 *  object that is not an Aura, Equipment or Fortification can't be attached at
 *  all (CR 701.3b); an Equipment equips a creature other than itself and a
 *  Fortification fortifies a land (CR 701.3a: it "can't be attached to an
 *  object … it couldn't equip, or fortify"). An Aura's enchant restriction is
 *  not re-read here: no explicit-`attachment` caller attaches an Aura, and the
 *  CR 704.5m state-based action already sweeps an illegally attached one. */
function canAttachTo(
    ctx: SpellContext,
    attachment: TargetSelection,
    host: TargetSelection
): boolean {
    const what = ctx.getCharacteristics(attachment);
    const onto = ctx.getCharacteristics(host);
    if (!what || !onto) return false;
    if (what.subtypes.includes("Equipment")) {
        return attachment.id !== host.id && onto.types.includes("Creature");
    }
    if (what.subtypes.includes("Fortification")) {
        return onto.types.includes("Land");
    }
    return what.subtypes.includes("Aura");
}

/** CR 603.10a (issue #11428) — the instance id of the object whose departure
 *  from the battlefield fired the resolving trigger (`{ departed: true }`),
 *  or undefined when the firing event is not a departure. */
function departedObjectId(
    event: SpellContext["triggerEvent"]
): string | undefined {
    if (event?.type === "PERMANENT_LEFT") return event.instanceId;
    if (event?.type === "CREATURE_DIED") return event.creatureInstanceId;
    return undefined;
}

/** CR 607.2a — "a <type> card exiled with this": the one card of the linked
 *  exile pile whose type line has any of `types`. Several match → the
 *  resolving controller chooses one (suspends until answered); none →
 *  undefined, and the reader does nothing (CR 609.3).
 *
 *  The pile is linked to the SOURCE, not to an owner: a doubled linked exile
 *  trigger can put creatures of two owners in it, so the pick spans every
 *  player's exile (`allControllers`, issue #11828) and offers each match. */
function pickLinkedExileCard(
    ctx: SpellContext,
    types: readonly CardType[]
): string | undefined | "suspend" {
    const matches = ctx
        .getCardsExiledWith(ctx.sourceInstanceId)
        .filter((c) => c.types.some((t) => types.includes(t)));
    if (matches.length <= 1) return matches[0]?.id;
    const picks = ctx.requestChoice({
        playerId: ctx.controller,
        // Unique per Op position: the pipeline keys on `step:choiceId`.
        choiceId: "linked-exile-card",
        kind: "choose-exile-card",
        zone: "exile",
        allControllers: true,
        candidateIds: matches.map((c) => c.id),
        count: 1,
        prompt: `Choose a ${types.join(" or ").toLowerCase()} card exiled with this.`,
    });
    if (picks === undefined) return "suspend";
    return picks[0];
}

/** Resolves an object selector to a TargetSelection: the announced target
 *  slot, or — inside a `forEach` over permanents (issue #807) — the bare
 *  `{ ref: "$each" }` naming the current member. Returns undefined when the
 *  slot is missing (illegal / removed at resolution), the binding was never
 *  captured, or the referenced permanent has since LEFT the battlefield —
 *  in every case the Op is skipped (CR 608.2b, the spell does as much as it
 *  can; a frozen-set member that left mid-iteration is not acted on). */
function resolveObjectRef(
    ctx: SpellContext,
    ref: EffectObjectSelector
): TargetSelection | undefined {
    if ("target" in ref) return ctx.targets[ref.target];
    // CR 713.8c (ADR 0161) — a meld-group partner `withMeldGroup` is acting
    // on, in whatever zone the split put it.
    const meldPartner = MELD_PARTNER_SELECTIONS.get(ctx)?.get(ref.ref);
    if (meldPartner) return meldPartner;
    // `$event.<field>` object ref (ADR 0049, issue #865) — the firing event's
    // permanent id, re-checked for battlefield presence (CR 608.2b) exactly
    // like a snapshot. Legal only at a trigger site (validator-enforced).
    if (isEventRef(ref.ref)) {
        const ev = resolveEventRef(ctx, ref.ref);
        if (!ev) return undefined;
        // CR 400.7e (issue #4127) — a `graveyard-card` field names the card a
        // zone change put into a graveyard ("return THAT CARD to its owner's
        // hand"), so its presence recheck is the graveyard, not the
        // battlefield. The validator admits this family only in `moveZone`'s
        // `target`, the one Op with a graveyard-card executor.
        if (ev.family === "graveyard-card") {
            const owner = ctx.getGraveyardCardOwner(ev.id);
            return owner === undefined
                ? undefined
                : { type: "graveyard-card", id: ev.id, playerId: owner };
        }
        if (ev.family !== "object") return undefined;
        if (ctx.getOwnerId(ev.id) === undefined) return undefined;
        return { type: "permanent", id: ev.id };
    }
    if (!ref.ref.startsWith("$") || ref.ref.includes(".")) return undefined;
    const snap = readBinding(ctx, ref.ref);
    const id = snap?.[SNAP_ID];
    if (!id) return undefined;
    // CR 608.2b — the snapshotted object must still be on the battlefield;
    // `getOwnerId` is battlefield-scoped, so undefined means it left.
    if (ctx.getOwnerId(id) !== undefined) {
        return { type: "permanent", id };
    }
    // CR 115.4 — a `forEach { set: "targets" }` member that is a PLAYER target
    // binds its player id; a player never leaves the game mid-resolution here.
    if (ctx.apNapOrder().includes(id)) return { type: "player", id };
    // CR 608.2h (issue #1101) — a `lookDistribute` `bind` snapshots the KEPT card
    // right after it moves library → hand: it never becomes a permanent, so
    // the battlefield check above always misses for it. Fall back to a
    // hand-card lookup in the snapshot's OWNER slot before giving up —
    // Reviving Vapors' `manaValue: { of: { ref: "$name" } }` resolves
    // through here.
    const ownerId = snap[SNAP_OWNER];
    if (ownerId && ctx.getHandCards(ownerId).some((c) => c.id === id)) {
        return { type: "hand-card", id, playerId: ownerId };
    }
    // CR 608.2h (issue #1401) — the "blink" shape: an `exile` Op's own `bind`
    // snapshots the card BEFORE it moves (see `exile` below), so the ref
    // still names it after it lands in exile. Neither battlefield presence
    // nor the hand fallback above find it there, so check exile last before
    // giving up. Returned as the generic "card sitting in a non-battlefield
    // zone" carrier (`graveyard-card` — see `moveZone`'s target-shape
    // comment); `moveZone`'s `to: "battlefield"` branch re-derives the
    // ACTUAL zone (exile vs. graveyard) at the point it calls
    // `returnToBattlefield`, so this carrier choice is not mis-zoned.
    const exileOwnerId = ctx.getExileCardOwner(id);
    if (exileOwnerId) {
        return { type: "graveyard-card", id, playerId: exileOwnerId };
    }
    return undefined;
}

/** CR 404.3 (issue #1967) — resolves a DETERMINISTIC positional graveyard
 *  selector ("the top creature card of your graveyard" — Shallow Grave,
 *  Corpse Dance) to the graveyard-card carrier `moveZone`'s executor acts on.
 *
 *  ORDER (the load-bearing part). The graveyard is an ordered zone (CR 404.3)
 *  and this engine keeps `player.graveyard` in INSERTION order — every site
 *  that puts a card there APPENDS (`moveCard` / `removePermanentTo` in
 *  `gre/state.ts` both `push`; see the CR 404.3 notes at those two funnels).
 *  So index 0 is the OLDEST card (the BOTTOM of the pile) and the LAST index
 *  is the most recently added one — the TOP. `getGraveyardCards` maps over
 *  that array without reordering, so a `position: "top"` scan walks it
 *  BACKWARDS.
 *
 *  FILTERED SCAN, not a top-card type check: "the top **creature** card"
 *  means the topmost card MATCHING the filter, so a non-creature sitting
 *  above a creature is skipped over rather than making the effect fizzle.
 *  Matched through the same `matchesCardFilter` every other hidden-zone
 *  filter site uses; an omitted filter takes the outright top/bottom card.
 *
 *  Returns undefined — a clean CR 608.2b no-op — for an unresolvable player,
 *  an empty graveyard, or a filter nothing matches. */
function resolveGraveyardPosition(
    ctx: SpellContext,
    sel: EffectZonePositionSelector
): TargetSelection | undefined {
    const playerId = resolvePlayerRef(ctx, sel.player ?? "controller");
    if (playerId === undefined) return undefined;
    const cards = ctx.getGraveyardCards(playerId);
    const step = sel.position === "top" ? -1 : 1;
    const start = sel.position === "top" ? cards.length - 1 : 0;
    for (let i = start; i >= 0 && i < cards.length; i += step) {
        const card = cards[i];
        if (sel.filter && !matchesCardFilter(ctx, card, sel.filter)) continue;
        return { type: "graveyard-card", id: card.id, playerId };
    }
    return undefined;
}

/** CR 607 (issue #1319 foundation, generalized #1323) — the `moveZone` SIXTH
 *  shape's resolver: the first card, among every card CURRENTLY exiled and
 *  linked to the resolving ability's OWN source (`getCardsExiledWith`,
 *  `SpellContext`, mirrors `getCardsExiledWith`'s own player-then-array
 *  stable order), that matches an optional `filter`. Deliberately not a
 *  player choice on 2+ matches — see the `EffectExiledWithSourceSelector`
 *  moveZone-shape doc comment (`cards/types.ts`) for the "mirrors the
 *  positional-selector precedent" rationale. Returns undefined — a clean
 *  CR 608.2b no-op — when the linked pile is empty or nothing matches
 *  `filter`. `ownerId` (not `ctx.controller`) is the pile the card is
 *  spliced out of (CR 400.7 — the card sits in ITS OWN owner's exile,
 *  which may differ from the resolving ability's controller); a `controller`
 *  field on the Op itself is what redirects the reanimated permanent under
 *  the ability's controller ("under YOUR control"). */
function resolveExiledWithSource(
    ctx: SpellContext,
    filter: EffectCardFilter | undefined
): TargetSelection | undefined {
    const cards = ctx.getCardsExiledWith(ctx.sourceInstanceId);
    for (let i = 0; i < cards.length; i++) {
        const card = cards[i];
        if (filter && !matchesCardFilter(ctx, card, filter)) continue;
        return { type: "graveyard-card", id: card.id, playerId: card.ownerId };
    }
    return undefined;
}

/** Reduces the GENERIC portion of a printed `ManaCost` by `amount`, floored at
 *  {0} (CR 118.9 — a cost cannot be reduced below {0}); colored pips pass
 *  through untouched — a generic reduction never removes a colored pip (CR
 *  601.2f). Mirrors the existing `applyCostModifiers` clamp
 *  (`Math.max(0, generic - reduction)`, `convex/gre/state.ts`). A variable
 *  `{X}` marker contributes 0 to the generic total, matching `getManaValue`'s
 *  own X-counts-as-0 convention for a permanent target (CR 202.3 — the chosen
 *  X isn't preserved on the resulting permanent). Used by a `mayPay` Op's
 *  dynamically-derived cost leg (issue #1150, Flash — "pay its mana cost
 *  reduced by {2}").
 *
 *  CR 107.4e — a hybrid pip passes through as a hybrid pip: the may-pay mana
 *  leg is normalized by `normalizeManaCost`, which already owes the composite
 *  key, so "pay that spell's mana cost" on a {B/G} spell is payable with
 *  either colour. CR 107.4f — a Phyrexian pip is folded into one mana of its
 *  colour: DEVIATION, the 2-life alternative is not offered, because the
 *  may-pay payment path has no per-pip mana-or-life split (tracked-by: #4776). */
function reduceGenericMana(cost: ManaCost, amount: number): ManaCost {
    const result: ManaCost = {};
    const colorList = ["W", "U", "B", "R", "G", "C"] as const;
    for (let i = 0; i < colorList.length; i++) {
        const color = colorList[i];
        const v = (cost[color] ?? 0) + (cost.phyrexian?.[color] ?? 0);
        if (v) result[color] = v;
    }
    if (cost.hybrid?.length) result.hybrid = cost.hybrid.map((p) => [...p]);
    const generic =
        (typeof cost.X === "number" ? cost.X : 0) + (cost.generic ?? 0);
    const reduced = Math.max(0, generic - amount);
    if (reduced > 0) result.generic = reduced;
    return result;
}

/** Sentinel returned by `resolveMayPayCost` when a dynamically-derived cost's
 *  referenced object can't be resolved (CR 608.2b — it left the battlefield
 *  before this Op ran). Distinct from a resolved `cost: undefined` (the
 *  bare cost-free "you may" shape, issue #680) — the caller SKIPS the whole
 *  `mayPay` Op on this sentinel rather than risk an unpayable/wrong-priced
 *  mana leg, exactly like a missing player ref. */
const MAY_PAY_COST_UNRESOLVABLE = Symbol("mayPay-cost-unresolvable");

/** Resolves a `mayPay` Op's `cost` field to the concrete `MayPayCost`
 *  `SpellContext.requestMayPay` consumes. A static
 *  cost (the historical `MayPayCost` union) passes through unchanged.
 *
 *  A `DynamicMayPayManaCost` (`{ manaCostOf, reducedBy }`) is resolved HERE,
 *  at Op execution time: `manaCostOf` is a bare PICKS ref (an earlier
 *  `choice` Op's selected instance id — Flash's "the creature just put onto
 *  the battlefield"), looked up via `resolvePicks`; its printed mana cost is
 *  read via `ctx.getManaCost` (CR 608.2b — must still be on the battlefield,
 *  checked through `ctx.getOwnerId`), and the generic portion reduced by
 *  `reducedBy` (`reduceGenericMana`) — the resulting concrete `ManaCost`
 *  becomes the `mana` leg of a `MayPayCost`.
 *
 *  A `DynamicMayPayEnergyCost` (`{ energyEqualTo }`, Satya,
 *  Aetherflux Genius's "pay {E} equal to its mana value") is likewise
 *  resolved HERE: `energyEqualTo` is a full `EffectValue`, resolved through
 *  the SAME `resolveValue` every other numeric Op parameter uses (in
 *  practice `{ manaValue: { of: { ref: "$token" } } }` — the captured token's
 *  live mana value) — no bespoke reader, unlike the mana leg's dedicated
 *  `manaCostOf` shape. An unresolvable value (the referenced object left the
 *  battlefield, CR 608.2b) skips the whole Op exactly like a gone
 *  `manaCostOf` target.
 *
 *  A `DynamicMayPayGenericManaCost` (`{ genericEqualTo }`,
 *  Circular Logic's "pays {1} for each card in your graveyard") is the energy
 *  shape's twin one resource over: the `EffectValue` resolves through the same
 *  `resolveValue`, and the tally becomes the `generic` portion of the `mana`
 *  leg outright — there is no base to reduce, which is why it is its own shape
 *  rather than a `reducedBy` with a negative amount. A tally of zero yields an
 *  EMPTY mana cost, payable by anyone (CR 118.3a — players can always pay 0
 *  mana), which is the right reading of the idiom with an empty graveyard. */
function resolveMayPayCost(
    ctx: SpellContext,
    cost:
        | MayPayCost
        | DynamicMayPayManaCost
        | DynamicMayPayEnergyCost
        | DynamicMayPayGenericManaCost
        | undefined
): MayPayCost | undefined | typeof MAY_PAY_COST_UNRESOLVABLE {
    if (!cost) return cost;
    if ("reducedBy" in cost) {
        // CR 118.9 / 601.2f — "pay <base> reduced by <amount>". `reducedBy` is
        // a full `EffectValue` (issue #1958): a plain number is Flash's fixed
        // {2}, a `{ domain: … }` value is Draco's "{2} for each basic land
        // type among lands you control", resolved through the SAME
        // `resolveValue` every other numeric Op parameter uses.
        const amount = resolveValue(ctx, cost.reducedBy);
        if (amount === undefined) return MAY_PAY_COST_UNRESOLVABLE;
        // LITERAL base (Draco's {10}) — nothing to look up.
        if (cost.mana) return { mana: reduceGenericMana(cost.mana, amount) };
        // CR 202.1a — "pay THAT SPELL's mana cost": a `SPELL_CAST` trigger's
        // `$event.spell` names the spell on the stack. Presence on the stack
        // is the recheck (`getManaCost` misses a spell that left it), and a
        // spell with no mana cost is CR 118.6's unpayable cost — both skip the
        // Op, so the `if` on its unwritten binding reads false.
        if (isEventRef(cost.manaCostOf.ref)) {
            const spell = resolveStackObjectRef(ctx, cost.manaCostOf);
            const onStack = spell ? ctx.getManaCost(spell) : undefined;
            if (!onStack) return MAY_PAY_COST_UNRESOLVABLE;
            return { mana: reduceGenericMana(onStack, amount) };
        }
        // CR 202.1b / 118.6 — "pay ITS mana cost" where "it" is the ability's
        // own source: the live permanent, gone or costless = unpayable, so
        // the Op skips and the "if you don't" branch runs.
        if (cost.manaCostOf.ref === SOURCE_BINDING) {
            const source = resolveObjectRef(ctx, cost.manaCostOf);
            const own =
                source?.type === "permanent"
                    ? ctx.getManaCost(source)
                    : undefined;
            if (!own) return MAY_PAY_COST_UNRESOLVABLE;
            return { mana: reduceGenericMana(own, amount) };
        }
        const ids = resolvePicks(ctx, cost.manaCostOf);
        const id = ids?.[0];
        if (!id || ctx.getOwnerId(id) === undefined) {
            return MAY_PAY_COST_UNRESOLVABLE; // CR 608.2b — gone, skip
        }
        const printed = ctx.getManaCost({ type: "permanent", id });
        if (!printed) return MAY_PAY_COST_UNRESOLVABLE;
        return { mana: reduceGenericMana(printed, amount) };
    }
    if ("energyEqualTo" in cost) {
        const amount = resolveValue(ctx, cost.energyEqualTo);
        if (amount === undefined) return MAY_PAY_COST_UNRESOLVABLE;
        return { energy: amount };
    }
    if ("genericEqualTo" in cost) {
        const amount = resolveValue(ctx, cost.genericEqualTo);
        if (amount === undefined) return MAY_PAY_COST_UNRESOLVABLE;
        // CR 118.3a — {0} is payable by anyone, so an empty tally stays an
        // empty (never absent) mana leg rather than a cost-free "you may".
        return { mana: amount > 0 ? { generic: amount } : {} };
    }
    return withSourceExcluded(ctx, cost);
}

/** CR 701.21a + CR 118.3 — "you may sacrifice three OTHER nonland
 *  permanents": a permanent leg whose filter says `excludeSource` names the
 *  resolving ability's source, known only now. Baked into the concrete
 *  `excludeInstanceIds` the pending choice carries, so every reader of the
 *  leg downstream (affordability, the candidate scan, the submit check, the
 *  Bot) sees the same pool without a source id of its own — a bare
 *  `excludeSource` there would match nothing (`PermanentFilter`'s fail-closed
 *  reading), leaving the cost unpayable. */
function withSourceExcluded(ctx: SpellContext, cost: MayPayCost): MayPayCost {
    // The graveyard leg's "other than this card", baked the same way.
    if (
        "graveyard" in cost &&
        cost.graveyard !== undefined &&
        cost.graveyard.action !== "exile" &&
        cost.graveyard.excludeSource === true
    ) {
        const leg = { ...cost.graveyard };
        delete leg.excludeSource;
        return withSourceExcluded(ctx, {
            ...cost,
            graveyard: { ...leg, excludeInstanceIds: [ctx.sourceInstanceId] },
        });
    }
    if (!("permanent" in cost) || cost.permanent === undefined) return cost;
    const { excludeSource, ...filter } = cost.permanent.filter;
    if (excludeSource !== true) return cost;
    return {
        ...cost,
        permanent: {
            ...cost.permanent,
            filter: {
                ...filter,
                excludeInstanceIds: [
                    ...(filter.excludeInstanceIds ?? []),
                    ctx.sourceInstanceId,
                ],
            },
        },
    };
}

/** Maps a `gainControl` Op's `while-…` duration discriminator onto the
 *  runtime `ControlChangeCondition` the conditional-control SBA re-evaluates
 *  (CR 611.2b, issue #848). An omitted duration is the INDEFINITE reassignment
 *  (CR 611.2a; no condition — control never reverts on its own, the Ghazbán
 *  Ogre shape).
 *  The `controller-controls-source` kind carries the new controller's id (it
 *  holds "for as long as YOU control the source", where YOU is who just gained
 *  control). */
function gainControlCondition(
    duration: Exclude<GainControlDuration, "until-end-of-turn"> | undefined,
    newControllerId: string
): ControlChangeCondition | undefined {
    switch (duration) {
        case undefined:
            return undefined;
        case "while-you-control-source":
            return {
                kind: "controller-controls-source",
                controllerId: newControllerId,
            };
        case "while-source-tapped":
            return { kind: "source-tapped" };
        case "while-source-tapped-and-power-ge":
            return { kind: "source-tapped-and-power-ge" };
    }
}

/** Resolves a bare picks ref (`{ ref: "$picked" }`) to the instance ids a
 *  `choice` Op recorded, or undefined when the binding was never captured
 *  (the choice found no candidates / its player selector failed — CR 608.2b,
 *  the consuming Op skips). */
function resolvePicks(
    ctx: SpellContext,
    ref: { ref: string }
): string[] | undefined {
    // A picks ref is the bare binding name — no property (the validator
    // enforces the shape).
    if (!ref.ref.startsWith("$") || ref.ref.includes(".")) return undefined;
    return readBinding(ctx, ref.ref);
}

/** CR 701.20a — the two halves of ONE public reveal, fired together (ADR 0026,
 *  issue #3425). `markKnownToAll` is the PERSISTENT grant (the revealed card
 *  keeps a face-up "eye" in every player's projection until an uncertainty
 *  event clears it); `notifyReveal` is the TRANSIENT "show that card to all
 *  players for a brief time" dialog. Splitting them was a per-Op author
 *  discipline the `reveal` Op silently failed for its whole shipped life, so
 *  the pair lives in ONE function every all-players reveal site calls.
 *
 *  The notification doubles as the record of WHAT was just made public: a
 *  placement that runs later in the same resolution reads `pendingReveals`
 *  back to decide whose knowledge survives (`putLibraryCardsOnTop`,
 *  `gre/state.ts`). */
function revealToAllPlayers(
    ctx: SpellContext,
    zoneOwnerId: string,
    cardInstanceIds: string[]
): void {
    ctx.markKnownToAll(zoneOwnerId, cardInstanceIds);
    ctx.notifyReveal(
        ctx.allPlayerIds.slice(),
        cardInstanceIds,
        ctx.sourceCardId,
        "reveal"
    );
}

/** Captures a snapshot of `target`'s current characteristics under `name`,
 *  persisted in the stack item's `collectedChoices` (via `noteChoice`) so it
 *  survives a later suspension and a DB round-trip. Called by object-moving
 *  Ops BEFORE the zone change, so a later ref reads last-known information
 *  (CR 608.2h). `target` is normally a battlefield permanent (destroy/exile,
 *  a bounce); a `moveZone` graveyard-card reanimation (issue #680) can also
 *  bind — `getPower`/`getToughness`/`getController`/`getOwnerId` are
 *  battlefield-scoped and meaningless for a card that never was on the
 *  battlefield (CR 208.2), so those slots fall back to 0/0/owner/owner for a
 *  non-permanent target (a graveyard card's "controller" and "owner" are the
 *  same player, CR 108.3/110.2 — nobody else can control a card that isn't a
 *  permanent); `getManaValue` (SNAP_MANA_VALUE) already dispatches on
 *  `target.type`. A `dealDamage` recipient can be a PLAYER: it snapshots as
 *  itself, its id in the controller and owner slots. */
function bindSnapshot(
    ctx: SpellContext,
    name: string,
    target: TargetSelection
): void {
    const isPermanent = target.type === "permanent";
    // CR 608.2b (issue #2287) — every permanent slot below is battlefield-
    // scoped, so a permanent that has ALREADY left has nothing to snapshot:
    // leave the binding uncaptured and let every ref to it skip its Op, the
    // same contract the forEach member guard uses one screen down. Reachable
    // when an earlier Op in the same script removed the announced target and
    // a later Op binds the same slot. This can only turn a raise into a skip:
    // when the object IS present, nothing here changes.
    if (isPermanent && ctx.getOwnerId(target.id) === undefined) return;
    const chars = ctx.getCharacteristics(target);
    // A PLAYER (a `dealDamage` recipient) is its own controller and owner, so
    // "that player or that permanent's controller" is one `.controller` read.
    // A SPELL's controller is its caster, read off the stack while
    // it is still there; its owner is not tracked here, so that slot stays "".
    const holder =
        target.type === "player"
            ? target.id
            : target.type === "spell"
              ? ctx.findController(target)
              : target.playerId;
    ctx.noteChoice(name, [
        String(isPermanent ? ctx.getPower(target) : 0),
        String(isPermanent ? ctx.getToughness(target) : 0),
        isPermanent ? ctx.getController(target) : (holder ?? ""),
        // SNAP_ID (issue #807) — lets a forEach body act on the snapshotted
        // member via `{ ref: "$each" }`; readers re-check battlefield
        // presence before acting (CR 608.2b).
        target.id,
        // SNAP_MANA_VALUE (issue #680) — CR 202.3, read before the object
        // moves so a graveyard-card reanimation's mana value survives the
        // zone change (Reanimate).
        String(ctx.getManaValue(target)),
        // SNAP_OWNER (issue #1106) — CR 108.3, immutable and DISTINCT from
        // controller (Recoil: "return target permanent to its OWNER's hand.
        // Then that player discards" — the owner, not a Spinal Embrace thief
        // who currently controls it). `getOwnerId` is battlefield-scoped like
        // `getController`, so it's read here, BEFORE the zone change, and
        // falls back to "" only defensively (the target is still on the
        // battlefield at bind time by construction).
        (isPermanent
            ? ctx.getOwnerId(target.id)
            : target.type === "spell"
              ? undefined
              : holder) ?? "",
        // SNAP_IS_PERMANENT_CARD (issue #1311) — CR 205/110.1, read BEFORE
        // the object moves (mirrors SNAP_MANA_VALUE's own pre-move capture;
        // `isPermanentCard`'s graveyard-card/hand-card branches require the
        // card still be findable in its owner's zone array).
        ctx.isPermanentCard(target) ? "1" : "0",
        // SNAP_TYPES / SNAP_SUBTYPES / SNAP_NAME (Minsc & Boo) — CR 205 /
        // 201.2, read BEFORE the object moves so "if the sacrificed creature
        // WAS a Hamster" survives the object ceasing to exist (CR 704.5d — a
        // sacrificed token is never in a graveyard to look up).
        (chars?.types ?? []).join(SNAP_LIST_SEP),
        (chars?.subtypes ?? []).join(SNAP_LIST_SEP),
        chars?.name ?? "",
    ]);
}

/** The POOL half of a `choice` Op — the fields that decide WHICH cards are
 *  eligible, as opposed to who picks and how many. `selectAtRandom`
 *  (issue #1702) reads its pool through the same `choiceCandidates`, so a
 *  random pick and a chosen one can never disagree about eligibility. */
type ChoicePool = Pick<
    OpOf<"choice">,
    "zone" | "filter" | "candidates" | "superlative" | "allControllers"
>;

/** What `choiceCandidates` found, and how much of the zone it looked at.
 *  `wholeZone` is REQUIRED on every return so that no path can be added
 *  without answering it: `true` only when every card in the zone was
 *  examined (a filter may still narrow which of them are pickable), `false`
 *  for a set named some other way — announced targets, a bound or revealed
 *  set, a fail-closed empty pool.
 *
 *  It is load-bearing for the LIBRARY: CR 701.23a — to search is to "look at
 *  all cards in that zone", so a `search-library` choice sets
 *  `PendingChoice.isSearch` (which emits `LIBRARY_SEARCHED`) only over a
 *  `wholeZone` pool. A path narrowing a library pool to a window — a peeked
 *  top N, a set an earlier Op supplied — is no longer a search, and must
 *  return `false` or it fires "whenever a player searches" triggers falsely. */
type ChoicePoolResult = {
    available: number;
    candidateIds?: string[];
    wholeZone: boolean;
};

/** CR 400.2 (issue #2600) — resolves a PUBLIC-zone `candidates` set (the
 *  "from among them" shape): the ids the named picks bindings hold, in binding
 *  order, intersected with the zone's CURRENT contents and narrowed by the
 *  Op's `filter`. The intersection is this branch's CR 608.2b drop-what-left
 *  policy — a bound card another effect has since moved out of the zone falls
 *  out and the count clamps, exactly as the battlefield branch's presence
 *  recheck and the library branch's own intersection do. An UNCAPTURED binding
 *  (its Op was skipped, or milled nothing) yields an empty set, never the whole
 *  zone: a candidate source that does not resolve must not widen the pick.
 *  Resolved through `resolvePicks`, not `resolveObjectRef` — a graveyard or
 *  exile card is not a battlefield permanent, so the snapshot path's presence
 *  recheck would reject every one of them. */
function boundSetCandidates(
    ctx: SpellContext,
    op: ChoicePool,
    cards: readonly (Parameters<typeof matchesCardFilter>[1] & {
        id: string;
    })[]
): ChoicePoolResult & { candidateIds: string[] } {
    const present = new Map(cards.map((c) => [c.id, c]));
    const ids: string[] = [];
    const selectorList = op.candidates ?? [];
    for (let i = 0; i < selectorList.length; i++) {
        const selector = selectorList[i];
        if (!("ref" in selector)) continue;
        const idList = resolvePicks(ctx, selector) ?? [];
        for (let j = 0; j < idList.length; j++) {
            const id = idList[j];
            const card = present.get(id);
            if (!card || ids.includes(id)) continue;
            if (op.filter && !matchesCardFilter(ctx, card, op.filter)) continue;
            ids.push(id);
        }
    }
    return { available: ids.length, candidateIds: ids, wholeZone: false };
}

/** Issue #1702 — the eligible ids of a `selectAtRandom`
 *  pick, through `choice`'s `choiceCandidates` so the two Ops share one
 *  eligibility rule. That function leaves an UNFILTERED hand or library as a
 *  bare count (a `choice` there needs no allow-list); a random pick needs the
 *  ids, so the whole zone is enumerated for exactly those two cases. `top`
 *  then windows a library to its first N cards: an unresolvable `top` leaves
 *  no candidate, never the whole library. */
function randomSelectionPool(
    ctx: SpellContext,
    op: OpOf<"selectAtRandom">,
    ownerId: string
): string[] {
    const pool: ChoicePool = {
        zone: op.zone,
        ...(op.filter ? { filter: op.filter } : {}),
    };
    const ids =
        choiceCandidates(ctx, pool, ownerId).candidateIds ??
        (op.zone === "hand"
            ? ctx.getHandIds(ownerId)
            : ctx.getLibraryCards(ownerId).map((c) => c.id));
    if (op.top === undefined) return ids.slice();
    const top = resolveValue(ctx, op.top);
    if (top === undefined) return [];
    const window = new Set(ctx.peekLibraryTop(ownerId, Math.max(0, top)));
    return ids.filter((id) => window.has(id));
}

/** CR 608.2h — the ids among `ids` tied for the greatest (or least) `stat`.
 *  Power is the layer-computed effective power (an anthem changes who is
 *  greatest); mana value is the instance's own cost (CR 202.3), so a token or
 *  copy with no mana cost ranks as 0. An empty pool has no extreme and leaves
 *  no candidates. */
function extremeByStat(
    ctx: SpellContext,
    ids: readonly string[],
    superlative: NonNullable<OpOf<"choice">["superlative"]>
): string[] {
    const read = (id: string): number => {
        const target = { type: "permanent" as const, id };
        switch (superlative.stat) {
            case "power":
                return ctx.getPower(target);
            case "mana-value":
                return ctx.getManaValue(target);
            default:
                return superlative.stat satisfies never;
        }
    };
    const scored = ids.map((id) => ({ id, value: read(id) }));
    if (scored.length === 0) return [];
    const pick = superlative.extreme === "greatest" ? Math.max : Math.min;
    const extreme = pick(...scored.map((entry) => entry.value));
    return scored
        .filter((entry) => entry.value === extreme)
        .map((entry) => entry.id);
}

/** Computes how many candidates a `choice` Op actually has, plus the
 *  graveyard allow-list when applicable. The pick count is clamped to this
 *  (CR 608.2b — the chooser cannot be asked for more than exists; "discard
 *  two cards" with one card in hand discards one, CR 701.9b). `zoneOwnerId`
 *  is the owner of the zone being read — the chooser by default, but a
 *  different player when the Op's `zoneOwnerId` field is set (issue #920 —
 *  "target player reveals their hand, YOU choose a card from it").
 *  `librarySearcherId` names the player SEARCHING a library, whose look may be
 *  narrowed to its top cards (CR 701.23f): still a search, so still
 *  `wholeZone`. */
function choiceCandidates(
    ctx: SpellContext,
    op: ChoicePool,
    zoneOwnerId: string,
    librarySearcherId?: string
): ChoicePoolResult {
    // Fail closed if a script bypassed the validator: a restriction that
    // cannot be applied here must leave NO candidate, never the whole zone.
    if (
        op.superlative &&
        (op.zone !== "battlefield" || op.candidates || op.allControllers)
    ) {
        return { available: 0, candidateIds: [], wholeZone: false };
    }
    if (op.zone === "battlefield-or-stack") {
        // CR 609.7a (issue #5601) — "a source of your choice": the
        // pool of `gre/damageSourceChoice.ts`, narrowed by the printed
        // qualifier, decided ONCE as the choice is raised and carried as the
        // explicit allow-list the submit validator, the client and the Bot
        // all read. Never a target (CR 115.1): the pool ignores shroud,
        // hexproof and protection.
        const filter = toDamageSourceFilter(ctx, op.filter);
        if (filter === UNMATCHABLE_FILTER) {
            return { available: 0, candidateIds: [], wholeZone: false };
        }
        const ids = ctx.getDamageSourceChoiceIds(filter);
        return { available: ids.length, candidateIds: ids, wholeZone: true };
    }
    if (op.zone === "battlefield") {
        // CR 601.2c / 608.2 — `candidates` narrows the pick to specific
        // ALREADY-KNOWN objects (the announced targets) instead of the whole
        // battlefield, so "choose one of THEM" is a click on a card. Each
        // selector is re-resolved now: one that no longer names a battlefield
        // permanent has left in response and simply drops out (CR 608.2b), and
        // the count clamps to what remains, exactly as a zone-wide choice
        // clamps to availability. A `filter` still narrows the resolved set.
        if (op.candidates) {
            const ids: string[] = [];
            const selectorList = op.candidates;
            for (let i = 0; i < selectorList.length; i++) {
                const selector = selectorList[i];
                const resolved = resolveObjectRef(ctx, selector);
                if (!resolved || resolved.type !== "permanent") continue;
                if (ids.includes(resolved.id)) continue;
                ids.push(resolved.id);
            }
            const narrowed = toPermanentFilter(ctx, op.filter);
            // CR 608.2b — an unresolvable dynamic filter narrows the
            // candidate set to nothing (never to "unfiltered").
            if (narrowed === UNMATCHABLE_FILTER) {
                return { available: 0, candidateIds: [], wholeZone: false };
            }
            const filtered = op.filter
                ? ids.filter((id) =>
                      ctx.getBattlefieldIds(zoneOwnerId, narrowed).includes(id)
                  )
                : ids;
            return {
                available: filtered.length,
                candidateIds: filtered,
                wholeZone: false,
            };
        }
        const filter = toPermanentFilter(ctx, op.filter);
        if (filter === UNMATCHABLE_FILTER) {
            return { available: 0, candidateIds: [], wholeZone: false };
        }
        // CR 608.2h — a superlative narrows the pool to the permanents tied
        // for the extreme stat, decided ONCE here as the choice is raised and
        // carried as an explicit allow-list (the submit validator, the client
        // and the Bot all read `candidateIds`). The validator pins this to the
        // zone owner's own battlefield, so the set ranked is the set filtered.
        if (op.superlative) {
            const ids = extremeByStat(
                ctx,
                ctx.getBattlefieldIds(zoneOwnerId, filter),
                op.superlative
            );
            return {
                available: ids.length,
                candidateIds: ids,
                wholeZone: true,
            };
        }
        // `allControllers` — every battlefield counts toward the clamp, so
        // "untap up to two lands" with one land of each player's still asks
        // for two. The pool itself is left to the `PendingChoice` flag, which
        // the submit validator already reads (CR 608.2b clamp only here).
        const owners = op.allControllers ? ctx.allPlayerIds : [zoneOwnerId];
        return {
            available: owners.reduce(
                (n, owner) => n + ctx.getBattlefieldIds(owner, filter).length,
                0
            ),
            wholeZone: true,
        };
    }
    if (op.zone === "hand-or-graveyard") {
        // CR 400.1 — one pick over the zone owner's own hand AND graveyard
        // ("a Bird creature card from your hand or graveyard"): both zones are
        // known to their owner, so the filter is applied here, hand first,
        // and the result is ALWAYS carried as the explicit allow-list the
        // submit validator, the client and the Bot read — the pool is not one
        // zone, so "whole zone, unfiltered" has no reading.
        const pool = [
            ...ctx.getHandCards(zoneOwnerId),
            ...ctx.getGraveyardCards(zoneOwnerId),
        ];
        const ids = (
            op.filter
                ? pool.filter((c) => matchesCardFilter(ctx, c, op.filter!))
                : pool
        ).map((c) => c.id);
        return { available: ids.length, candidateIds: ids, wholeZone: false };
    }
    if (op.zone === "hand") {
        // A hand is hidden to the opponent but known to its owner — same
        // reasoning as the library branch below (issue #677): a type/
        // subtype/supertype/color/mana-value restriction (Stoneforge Mystic's
        // "an Equipment card from your hand") is precomputed as an explicit
        // `candidateIds` allow-list via the shared matcher. No filter — every
        // card in hand is eligible.
        if (!op.filter) {
            return { available: ctx.getHandSize(zoneOwnerId), wholeZone: true };
        }
        const filter = op.filter;
        const ids = ctx
            .getHandCards(zoneOwnerId)
            .filter((c) => matchesCardFilter(ctx, c, filter))
            .map((c) => c.id);
        return { available: ids.length, candidateIds: ids, wholeZone: true };
    }
    if (op.zone === "library") {
        // CR 701.20a / 400.2 (issue #3205, Intuition) — `candidates` on a
        // LIBRARY pick names cards a preceding step in this same script both
        // bound and REVEALED ("it remains revealed for as long as necessary to
        // complete the parts of the effect that card is relevant to"), so the
        // set IS public knowledge at the moment the pick is raised even though
        // the zone is not (400.2: a library is hidden "even if all the cards in
        // one such zone happen to be revealed"). The validator enforces both
        // the reveal and `kind: "choose-library-card"`; this branch only has to
        // resolve the bindings.
        //
        // Resolved through `resolvePicks`, not `resolveObjectRef`: a library
        // card is not a battlefield permanent, so the snapshot path's
        // presence recheck would reject every one of them. Intersected with
        // the library's CURRENT contents instead, which is the same CR 608.2b
        // drop-what-left policy the battlefield branch gets from that
        // recheck — a revealed card another effect moved out of the library
        // before this pick simply falls out, and the count clamps.
        //
        // `filter` narrows the bound set (issue #11071 — "a creature card with
        // mana value X or less FROM AMONG THOSE CARDS"): the submit validator
        // has no characteristics to check a hidden-zone pick against, so the
        // allow-list built here is the ONLY place the filter can bite, and an
        // unfiltered list would admit every bound card (fail OPEN).
        if (op.candidates) {
            const libraryById = new Map(
                ctx.getLibraryCards(zoneOwnerId).map((c) => [c.id, c])
            );
            const ids: string[] = [];
            const selectorList2 = op.candidates;
            for (let i = 0; i < selectorList2.length; i++) {
                const selector = selectorList2[i];
                if (!("ref" in selector)) continue;
                const idList = resolvePicks(ctx, selector) ?? [];
                for (let j = 0; j < idList.length; j++) {
                    const id = idList[j];
                    const card = libraryById.get(id);
                    if (card === undefined || ids.includes(id)) continue;
                    if (op.filter && !matchesCardFilter(ctx, card, op.filter))
                        continue;
                    ids.push(id);
                }
            }
            return {
                available: ids.length,
                candidateIds: ids,
                wholeZone: false,
            };
        }
        // A library is hidden — the submit validator has no card
        // characteristics to check a raw pick against, so a type/subtype/
        // supertype/color/mana-value restriction (issue #677 — "search … for
        // a [type] card" / "… a BASIC land card" / "… a green creature card",
        // the tutor/fetchland pattern) must be precomputed here as an
        // explicit `candidateIds` allow-list via the shared `matchesCardFilter`
        // matcher (mirrors `countSet`'s graveyard branch). No filter — every
        // card in the library is eligible (Vampiric Tutor, Entomb).
        const looked =
            librarySearcherId === undefined
                ? undefined
                : ctx.getLibrarySearchWindow(librarySearcherId, zoneOwnerId);
        const libraryCards = ctx.getLibraryCards(zoneOwnerId);
        if (!op.filter && looked === undefined) {
            return { available: libraryCards.length, wholeZone: true };
        }
        const filter = op.filter;
        const ids = libraryCards
            .filter((c) => looked === undefined || looked.includes(c.id))
            .filter((c) => !filter || matchesCardFilter(ctx, c, filter))
            .map((c) => c.id);
        return { available: ids.length, candidateIds: ids, wholeZone: true };
    }
    // graveyard — a public zone: eligibility is the snapshot taken when the
    // choice is raised, carried as an explicit allow-list (the submit
    // validator gates graveyard picks on `candidateIds`). A type/subtype/
    // mana-value restriction (issue #680 — Titania's "a LAND card", Exhume's
    // "a CREATURE card") is precomputed the same way as the hand/library
    // branches above (mirrors `countSet`'s graveyard branch too). No filter —
    // every card in the graveyard is eligible (Eternal Witness).
    if (op.zone === "exile") {
        // Exile — a public zone (CR 400.2), same shape as graveyard: an
        // explicit `candidateIds` allow-list, precomputed via the shared
        // matcher (issue #1156 — Dauthi Voidwalker's `hasCounter` filter,
        // "an exiled card ... with a void counter on it"). No filter — every
        // card in the exile is eligible.
        const exileCards = ctx.getExileCards(zoneOwnerId);
        // issue #2600 — "from among them" in a public zone: the pick is scoped
        // to what an earlier Op in THIS script bound, not to the whole zone.
        if (op.candidates) return boundSetCandidates(ctx, op, exileCards);
        const ids = op.filter
            ? exileCards
                  .filter((c) => matchesCardFilter(ctx, c, op.filter!))
                  .map((c) => c.id)
            : exileCards.map((c) => c.id);
        return { available: ids.length, candidateIds: ids, wholeZone: true };
    }
    // graveyard — a public zone: eligibility is the snapshot taken when the
    // choice is raised, carried as an explicit allow-list (the submit
    // validator gates graveyard picks on `candidateIds`). A type/subtype/
    // mana-value restriction (issue #680 — Titania's "a LAND card", Exhume's
    // "a CREATURE card") is precomputed the same way as the hand/library
    // branches above (mirrors `countSet`'s graveyard branch too). No filter —
    // every card in the graveyard is eligible (Eternal Witness).
    const graveyardCards = ctx.getGraveyardCards(zoneOwnerId);
    // issue #2600 — "mill three cards. You may put a land card from among them
    // into your hand": the candidate set is the cards THIS script just moved
    // here, so the pick cannot reach one that was already in the graveyard.
    if (op.candidates) return boundSetCandidates(ctx, op, graveyardCards);
    const ids = op.filter
        ? graveyardCards
              .filter((c) => matchesCardFilter(ctx, c, op.filter!))
              .map((c) => c.id)
        : graveyardCards.map((c) => c.id);
    return { available: ids.length, candidateIds: ids, wholeZone: true };
}

/** CR 701.23a / 701.20a (issue #3808) — resolve a categorised library
 *  `choice`'s `categories` into the `{ label, cardIds }` buckets the
 *  `PendingChoice` carries, the bipartite core validates against and the
 *  client gates its clicks with (`gre/categorizedPick.ts`).
 *
 *  The buckets are cut out of the pool `choiceCandidates` already produced
 *  (`poolIds`), NOT out of the raw library: that is what makes `filter` and
 *  `candidates` compose — Guided Passage's categories are resolved over
 *  exactly the revealed set its `candidates` named, and a card that fell out
 *  of the library since the reveal is already gone from the pool. An absent
 *  `poolIds` means "the whole zone" (the unfiltered branch), so the library
 *  is read directly there.
 *
 *  A category matching nothing stays in the list as an EMPTY bucket rather
 *  than being dropped: the bipartite matching needs it to contribute nothing
 *  to the maximum, and `count.max` is read straight off that matching. It is
 *  NOT kept for display — the library grid picker renders one flat,
 *  unlabelled grid and passes `categories` to `CardsPile` only for a
 *  `look-distribute` pick (`src/components/board/player-library.tsx`), so a
 *  chooser sees the per-click gate refuse a second Forest without being told
 *  which bucket it belonged to. Recorded in `docs/findings/`. */
function resolveChoiceCategories(
    ctx: SpellContext,
    op: OpOf<"choice">,
    zoneOwnerId: string,
    poolIds: string[] | undefined
): { label: string; cardIds: string[] }[] {
    const zoneCards = ctx.getLibraryCards(zoneOwnerId);
    const pool =
        poolIds === undefined
            ? zoneCards
            : zoneCards.filter((c) => poolIds.includes(c.id));
    return (op.categories ?? []).map((category) => ({
        label: category.label,
        cardIds: pool
            .filter((c) => matchesCardFilter(ctx, c, category.filter))
            .map((c) => c.id),
    }));
}

/** CR 701.23a (issue #6475) — resolve a `distinctBy` library search into the
 *  card id → key table the `PendingChoice` carries (`gre/distinctPick.ts`).
 *  Cut out of the pool `choiceCandidates` produced, so `filter` and
 *  `candidates` compose. A card with no power (a noncreature, CR 208.3) gets no
 *  entry under `"power"` and so can never be picked. */
function resolveDistinctKeys(
    ctx: SpellContext,
    op: OpOf<"choice">,
    zoneOwnerId: string,
    poolIds: string[] | undefined
): Record<string, string> {
    const zoneCards = ctx.getLibraryCards(zoneOwnerId);
    const keys: Record<string, string> = {};
    for (let i = 0; i < zoneCards.length; i++) {
        const card = zoneCards[i];
        if (poolIds !== undefined && !poolIds.includes(card.id)) continue;
        const key =
            op.distinctBy === "power"
                ? card.power === undefined
                    ? undefined
                    : String(card.power)
                : card.name;
        if (key !== undefined) keys[card.id] = key;
    }
    return keys;
}

/** CR 202.3 — narrow a graveyard pick's pool to the cards a
 *  `maxTotalManaValue` cap admits (one whose own mana value exceeds the cap
 *  never fits) and size the pick by the cheapest candidates that fit together
 *  (`gre/totalManaValuePick.ts`). Cut out of the pool `choiceCandidates`
 *  produced, so `filter` and `candidates` compose. */
function resolveManaValueCap(
    ctx: SpellContext,
    cap: number,
    zoneOwnerId: string,
    poolIds: string[] | undefined
): { candidateIds: string[]; available: number } {
    const manaValues = new Map<string, number>();
    const zoneCards = ctx.getGraveyardCards(zoneOwnerId);
    for (let i = 0; i < zoneCards.length; i++) {
        const card = zoneCards[i];
        if (poolIds !== undefined && !poolIds.includes(card.id)) continue;
        if (card.manaValue <= cap) manaValues.set(card.id, card.manaValue);
    }
    const candidateIds = [...manaValues.keys()];
    const available = maxPicksUnderTotalManaValue(
        candidateIds,
        (id) => manaValues.get(id) ?? 0,
        cap
    );
    return { candidateIds, available };
}

/** `revealUntilMatch`'s router (issue #10561): send revealed library cards
 *  to one zone, a battlefield entry going through
 *  `putFromLibraryOntoBattlefield` (CR 110.5b — `entry` is the authored
 *  "onto the battlefield tapped [and attacking]" entry, CR 508.4) and every
 *  other zone through `moveCardById`. A card no longer in the library is
 *  skipped by both primitives (CR 101.3). */
function routeRevealedFromLibrary(
    ctx: SpellContext,
    playerId: string,
    ids: readonly string[],
    destination: RevealRouteDestination,
    entry?: AuthoredEntryState
): void {
    for (let i = 0; i < ids.length; i++) {
        const id = ids[i];
        if (destination === "battlefield") {
            ctx.putFromLibraryOntoBattlefield(playerId, id, {
                ...(entry !== undefined ? { authoredEntry: entry } : {}),
                // CR 614.12 — the routed cards enter at once.
                enteringTogether: ids,
            });
        } else {
            ctx.moveCardById(playerId, id, "library", destination);
        }
    }
}

/** The dialog of a dig that keeps nothing without a pick (`lookDistribute`,
 *  `revealAndCategorize`): no picker opened, so this is the only place the
 *  looked-at cards are shown. `reveal: "window"` reveals them to every player
 *  (CR 701.20a); otherwise it was a look, shown to `lookerId` alone
 *  (CR 701.20e, issue #15146). The path runs once, with no choice to resume
 *  from, so the dialog never double-pops. It grants no persistent Card
 *  Knowledge (ADR 0026): that stays with the cards' destination. */
function notifyNothingKept(
    ctx: SpellContext,
    lookerId: string,
    topIds: string[],
    reveal: "window" | "kept" | undefined
): void {
    const isPublic = reveal === "window";
    ctx.notifyReveal(
        isPublic ? ctx.allPlayerIds.slice() : [lookerId],
        topIds,
        ctx.sourceCardId,
        isPublic ? "reveal" : "look"
    );
}

/** Shared tail of `lookDistribute` (issue #984, extended #1266 / #1101): send the
 *  un-kept looked-at cards to `destination`. `pickSet` is the ids that went to
 *  hand; the un-kept set is every looked-at id not in it (incl. filter-
 *  ineligible cards). `chosenBottom`, when non-empty, is the player's ordering
 *  from the unified picker (the ADR 0026 known path); otherwise the cards fall
 *  in look order. `randomBottom` (Narset's "random order") suppresses the
 *  `markKnown` for a `library-bottom` destination — CR 401.4's random order is
 *  unobservable for face-down library cards, so no knowledge is granted;
 *  meaningless for `destination: "graveyard"`/`"exile"` (a public zone,
 *  ADR 0026). `counters` (issue #1570, Karn's silver counter) is stamped on
 *  each un-kept card when `destination` is `"exile"`. */
function bottomLookedAtCards(
    ctx: SpellContext,
    playerId: string,
    topIds: string[],
    pickSet: Set<string>,
    randomBottom: boolean,
    chosenBottom: string[] = [],
    destination: LookDistributeDestination = "library-bottom",
    counters?: Record<string, number>
): void {
    const restTop =
        chosenBottom.length > 0
            ? chosenBottom
            : topIds.filter((id) => !pickSet.has(id));
    if (restTop.length === 0) return;
    if (destination === "graveyard") {
        // CR 401.4 look + CR 614 (issue #1101, Reviving Vapors) — the un-kept
        // looked-at cards go to the graveyard instead of the library bottom,
        // one `moveCardById` per card. `moveCardById` already runs every move
        // through the graveyard-bound-redirect replacement (Yawgmoth's Will /
        // Dauthi Voidwalker) and emits CARD_PUT_INTO_GRAVEYARD for a card
        // that lands. `scryReorder`'s Surveil leg does not come through here:
        // it runs `SpellContext.orderTop`'s own graveyard leg, which applies
        // the same redirect and emits the same events. The graveyard is a
        // public zone, so no `markKnown` call (unlike the library-bottom
        // branch below).
        for (let j = 0; j < restTop.length; j++) {
            const id = restTop[j];
            ctx.moveCardById(playerId, id, "library", "graveyard");
        }
        return;
    }
    if (destination === "exile") {
        // CR 400.7 (issue #1570, Karn's +1) — the un-kept looked-at card(s) go
        // to their owner's exile, one `moveCardById` per card, each stamped
        // with `counters` (the silver counter) so a later "a card with a silver
        // counter on it" retrieval finds it. Exile is a public zone like the
        // graveyard leg above: no `markKnown`, no bottom-order pick.
        // CR 603.3b / 608.2i (issue #1558, PR #3549 review finding 1) — the
        // un-kept cards leave in ONE occurrence, so one batched
        // `CARDS_EXILED`, not one event per card. This leg carried the same
        // per-card defect `exileTopOfLibrary` was caught with; fixed as a
        // class rather than at the new Op alone.
        const exiled = ctx.moveCardsById(playerId, restTop, "library", "exile");
        for (let j = 0; j < exiled.length; j++) {
            const id = exiled[j];
            if (counters) ctx.stampCardCounters(id, counters);
        }
        return;
    }
    // Everything currently in the library minus the un-kept looked-at cards,
    // then the un-kept cards appended — a full reorder that lands the rest on
    // the true bottom (CR 401.4).
    const all = ctx.peekLibraryTop(playerId, Number.MAX_SAFE_INTEGER);
    const restSet = new Set(restTop);
    const below = all.filter((id) => !restSet.has(id));
    ctx.reorderLibraryTop(playerId, below.concat(restTop));
    // ADR 0026 — nobody else saw where these went, so what anyone knew about
    // them from before ends here, on the no-choice path too.
    ctx.forgetLibraryCards(playerId, restTop);
    if (!randomBottom) {
        // ADR 0026 — the bottomed cards were looked at and placed by the
        // controller, so they stay known until a shuffle. A random bottom
        // (Narset) grants no such knowledge.
        ctx.markKnown(playerId, restTop, playerId);
    }
}

/** `lookDistribute`'s keep router (issue #2070): the kept cards go to their
 *  keep zone. A picked id that has since left the library is a no-op in every
 *  primitive (CR 101.3).
 *    - `"hand"` — `moveCardById` library → hand.
 *    - `"battlefield"` (Aang, at the Crossroads) — a CR 400.7 zone change
 *      through `putFromLibraryOntoBattlefield`: the card is PUT, never cast
 *      (CR 601.2), it enters summoning sick (CR 302.6) and its own ETB
 *      triggers fire (CR 603.6a). `tapped` is the authored "onto the
 *      battlefield tapped" entry (CR 110.5b).
 *    - `"library-top"` (Thassa's Oracle) — `putLibraryCardsOnTop`; `picks[0]`
 *      ends up the very top when more than one is kept. */
function placeLookDistributeKeep(
    ctx: SpellContext,
    playerId: string,
    keepTo: OpOf<"lookDistribute">["keepTo"],
    picks: readonly string[],
    tapped: boolean
): void {
    if (keepTo === "library-top") {
        ctx.putLibraryCardsOnTop(playerId, [...picks]);
        return;
    }
    for (let i = 0; i < picks.length; i++) {
        const id = picks[i];
        if (keepTo === "hand") {
            ctx.moveCardById(playerId, id, "library", "hand");
        } else {
            ctx.putFromLibraryOntoBattlefield(playerId, id, {
                ...(tapped ? { authoredEntry: { entersTapped: true } } : {}),
                // CR 614.12 — the kept cards enter at once.
                enteringTogether: picks,
            });
        }
    }
}

/** Default prompt for a `lookDistribute` choice (issue #2070) — varies on
 *  every independent axis (`keepTo` for the kept pile, `destination` for the
 *  un-kept pile, `randomBottom` for who orders it) so the wording never claims
 *  a card goes to hand when it's headed to the library top, or vice-versa for
 *  the rest, and never asks the player to order a pile the engine shuffles
 *  (issue #7694 — "on the bottom of your library in a random order"). */
function keepPromptFor(
    keepTo: OpOf<"lookDistribute">["keepTo"],
    destination: LookDistributeDestination,
    randomBottom: boolean
): string {
    const keepPhrase =
        keepTo === "hand"
            ? "into your hand"
            : keepTo === "battlefield"
              ? "onto the battlefield"
              : "on top of your library";
    const restPhrase =
        destination === "graveyard"
            ? "put the rest into your graveyard"
            : destination === "exile"
              ? "put the rest into exile"
              : randomBottom
                ? "put the rest on the bottom of your library in a random order"
                : "order the rest on the bottom of your library";
    return `Choose which card(s) to put ${keepPhrase}, then ${restPhrase}.`;
}

/** CR 120.1 (generalised to every recipient shape by issue #1565)
 *  — when a `dealDamage` Op carries `source`, THAT bound permanent is the
 *  CR-120.1 source of the damage, not the resolving stack item. Backlash: the
 *  tapped creature (`$c`) deals its power to its controller. Pyrogoyf: the
 *  entering Lhurgoyf deals damage equal to its power to any target. Either way
 *  infect/lifelink/deathtouch, source-colour prevention/protection (CR 702.16e)
 *  and "a source deals damage" triggers key off the permanent, not the spell.
 *
 *  CR 615.12 / 614.9 — both locks ride the permanent-source
 *  branch too. It used to drop them silently, so a `source`-bearing Op carrying
 *  either flag was quietly preventable AND redirectable.
 *
 *  CR 608.2b — a source that has left the battlefield deals no damage, so a
 *  `source` that no longer resolves to a battlefield permanent is a no-op
 *  rather than a silent fallback to the stack item (which would attribute the
 *  damage to the WRONG object). */
function dealDamageSourcedFrom(
    ctx: SpellContext,
    op: OpOf<"dealDamage"> & { source: EffectObjectSelector },
    target: TargetSelection,
    amount: number
): void {
    const src = resolveObjectRef(ctx, op.source);
    if (src === undefined && !isSourceSelfRef(op.source)) {
        // CR 113.7a / 608.2h (issue #2713) — the LKI leg. `resolveObjectRef`
        // is battlefield-scoped (with hand/exile fallbacks), so a `bind`
        // snapshot naming an object THIS SAME script has just destroyed
        // resolves to nothing — which is exactly Goblin Tinkerer's shape:
        // "Destroy target artifact. THAT ARTIFACT deals damage equal to its
        // mana value to this creature." The rule is explicit that the object
        // as it MOST RECENTLY EXISTED does it, so the snapshot's id is handed
        // to the permanent-source pipeline, which performs its own
        // public-zone last-known lookup and no-ops only when nothing is left
        // to read. Distinct from the `$source` branch below: this names
        // another object, and dropping the damage would drop the clause.
        const snapped = snapshotIdOf(ctx, op.source);
        if (snapped !== undefined) {
            ctx.dealDamageFromPermanent(
                snapped,
                target,
                amount,
                op.unpreventable,
                op.unredirectable,
                op.excessToController
            );
        }
        return;
    }
    if (src && src.type === "permanent") {
        ctx.dealDamageFromPermanent(
            src.id,
            target,
            amount,
            op.unpreventable,
            op.unredirectable,
            op.excessToController
        );
        return;
    }
    // CR 113.7a / 608.2h — "The source can still perform the action even though
    // it no longer exists": a `$source` that has left the battlefield is not an
    // UNKNOWN source, it is the resolving ability's own object, which is exactly
    // what the default `dealDamage` path stamps (the stack item is the engine's
    // last-known clone of it). A creature whose OWN first trigger bounces it
    // (Sparkcaster's ETB pair) is the case: an explicit `$source` would
    // routinely fail to resolve by the time the ping resolves, and dropping the
    // damage there would be a regression on a card that has always dealt it.
    //
    // Deliberately NOT a blanket fallback: any other selector names a DIFFERENT
    // object (Backlash's `$c` bind snapshot), and substituting the resolving
    // spell for one we could not resolve would silently mis-attribute the
    // damage. Those stay a no-op, as they were before issue #1565.
    if (isSourceSelfRef(op.source)) {
        ctx.dealDamage(
            target,
            amount,
            op.unpreventable,
            op.unredirectable,
            undefined,
            op.excessToController
        );
    }
}

/** Every player's damage-dealt-this-turn tally (CR 120.3), the yardstick
 *  `dealDamage { bindDamagedPlayer }` measures its own damage against. */
function playerDamageTally(ctx: SpellContext): ReadonlyMap<string, number> {
    return new Map(
        ctx.allPlayerIds.map((id) => [id, ctx.getDamageDealtThisTurn(id)])
    );
}

/** CR 120.3 — binds the player whose damage tally rose across a `dealDamage`
 *  Op, i.e. the player that Op actually dealt damage to: prevention leaves
 *  the tally where it was, a redirection raises the redirected-to player's.
 *  Nothing rose → the binding stays uncaptured and a ref to it skips
 *  (CR 608.2b). A named player recipient whose tally rose is the one bound,
 *  even when another tally rose in the same Op (Eye for an Eye's reflected
 *  damage to the source's controller is not damage dealt "this way"); the
 *  seat scan only finds where a redirection sent the damage. */
function bindDamagedPlayer(
    ctx: SpellContext,
    name: string,
    before: ReadonlyMap<string, number>,
    recipient: TargetSelection
): void {
    const rose = (id: string) =>
        ctx.getDamageDealtThisTurn(id) > (before.get(id) ?? 0);
    const damaged =
        recipient.type === "player" && rose(recipient.id)
            ? recipient.id
            : ctx.allPlayerIds.find(rose);
    if (damaged !== undefined) ctx.noteChoice(name, [damaged]);
}

/** CR 120.1 — the object or player a `dealDamage` Op's `to` names, or
 *  undefined when it names nothing at resolution (CR 608.2b).
 *  `attackTargetOf` (CR 506.2 / 508.1b) is the player or planeswalker the
 *  named attacking creature is attacking, never targeted (CR 115.10). The
 *  creature's id is read WITHOUT a battlefield check: one that has left the
 *  battlefield still deals the damage to what it was attacking, as it last
 *  existed (CR 608.2h — the Myr Battlesphere ruling). Nothing to deal to when
 *  it was removed from combat while it stayed, or its planeswalker was (CR
 *  506.4). */
function damageRecipientOf(
    ctx: SpellContext,
    to: OpOf<"dealDamage">["to"]
): TargetSelection | undefined {
    if ("attackTargetOf" in to) {
        const attackerId = attackerIdOf(ctx, to.attackTargetOf);
        if (attackerId === undefined) return undefined;
        return ctx.getAttackTarget(attackerId) ?? undefined;
    }
    if ("player" in to) {
        const playerId = resolvePlayerRef(ctx, to.player);
        return playerId === undefined
            ? undefined
            : { type: "player", id: playerId };
    }
    return resolveObjectRef(ctx, to);
}

/** The instance id a `{ ref: "$binding" }` object selector snapshotted, or
 *  undefined for any other selector shape (an announced slot, an `$event`
 *  ref, a property path) or an uncaptured binding. The id alone — no zone
 *  check — which is what a last-known-information read needs (CR 608.2h). */
function snapshotIdOf(
    ctx: SpellContext,
    selector: EffectObjectSelector
): string | undefined {
    if (!("ref" in selector)) return undefined;
    const ref = selector.ref;
    if (!ref.startsWith("$") || ref.includes(".") || isEventRef(ref)) {
        return undefined;
    }
    return readBinding(ctx, ref)?.[SNAP_ID];
}

/** The instance id an `attackTargetOf` selector names, with NO zone check
 *  (issue #3244): `$source` is the resolving ability's own source, a bound ref
 *  its snapshot id, an announced slot its selected object. What that creature
 *  is attacking is combat state keyed by that id, and a creature that has left
 *  the battlefield keeps its entry — it deals its damage as it last existed
 *  (CR 608.2h). */
function attackerIdOf(
    ctx: SpellContext,
    selector: EffectObjectSelector
): string | undefined {
    if (isSourceSelfRef(selector)) return ctx.sourceInstanceId;
    if ("target" in selector) {
        const slot = ctx.targets[selector.target];
        return slot?.type === "permanent" ? slot.id : undefined;
    }
    const live = resolveObjectRef(ctx, selector);
    if (live?.type === "permanent") return live.id;
    return snapshotIdOf(ctx, selector);
}

/** CR 400.7a — the resolving ability's OWN SPELL as a `grantAbility`
 *  recipient: a cast trigger ("When you cast this spell, … it gains '…'")
 *  resolves while the spell it came from is still on the stack, where
 *  `resolveObjectRef`'s battlefield-scoped `$source` finds nothing. Only the
 *  INDEFINITE triggered-ability leg reaches it — the one grant shape an
 *  entry grant rider carries onto the battlefield; the primitive
 *  (`grantTriggeredAbilityPermanent`'s `"spell"` branch) re-checks that the
 *  id names a permanent spell still on the stack, so an activated ability
 *  whose source left the battlefield, or a spell countered in response, grants
 *  nothing (CR 400.7). A spell with the source's id that is still on the
 *  stack while this ability resolves sits BELOW it, so it was there when the
 *  ability was put on the stack: a recast of the same card would sit above the
 *  ability and resolve (or leave) first. */
function sourceSpellGrantTarget(
    ctx: SpellContext,
    op: Extract<EffectOp, { op: "grantAbility" }>
): TargetSelection | undefined {
    if (!op.grantedTriggeredId || op.duration !== undefined) return undefined;
    if (!isSourceSelfRef(op.target)) return undefined;
    return { type: "spell", id: ctx.sourceInstanceId };
}

/** CR 611.2c — the card a PICKS binding names, when it sits in exile: the
 *  recipient of an INDEFINITE activated-ability grant made to an exiled card
 *  (Q, Stacking the Deck: "exile cards … until you exile a nonland card. That
 *  nonland card gains '…'"). `resolveObjectRef` answers for a battlefield
 *  object or a snapshot; a `revealUntilMatch` `bind` is a plain list of ids
 *  with no snapshot, so it reads as nothing there. Returned in the
 *  `graveyard-card` carrier a card in a non-battlefield zone travels in; a card
 *  that is no longer in exile is a new object (CR 400.7) and grants nothing. */
function boundExileCardGrantTarget(
    ctx: SpellContext,
    op: Extract<EffectOp, { op: "grantAbility" }>
): TargetSelection | undefined {
    if (!op.grantedActivatedId || op.duration !== undefined) return undefined;
    if (!("ref" in op.target)) return undefined;
    const id = resolvePicks(ctx, op.target)?.[0];
    if (id === undefined) return undefined;
    const ownerId = ctx.getExileCardOwner(id);
    return ownerId === undefined
        ? undefined
        : { type: "graveyard-card", id, playerId: ownerId };
}

/** True for the `{ ref: "$source" }` selector — the ONE selector that denotes
 *  the resolving ability's own object, and therefore the one whose failure to
 *  resolve is answered by the default stack-item damage path (CR 113.7a). */
function isSourceSelfRef(selector: EffectObjectSelector): boolean {
    return (
        typeof selector === "object" &&
        selector !== null &&
        "ref" in selector &&
        selector.ref === "$source"
    );
}

/** CR 707.9 — an Effect Script "except" clause (`EffectCopyExcept`) as the
 *  `CopyEffectOptions` `applyCopy` interprets. 1:1 and JSON-pure; shared by
 *  both copy Ops (`createTokenCopy`, `becomeCopy`) so the two can never read
 *  the same clause differently. Arrays are copied so instance state never
 *  aliases a module-level card definition. */
function copyOptionsFromExcept(
    ctx: SpellContext,
    except: EffectCopyExcept | undefined
): CopyEffectOptions {
    if (!except) return {};
    // CR 707.9a "except it has this ability" — the ability is the one printed
    // on the card that prints the RESOLVING ability (a copy that gained it
    // resolves it from Thespian's Stage's definition, not the land it copies).
    const abilityCardId = ctx.abilityCardId ?? ctx.sourceCardId;
    return {
        ...(except.name !== undefined ? { name: except.name } : {}),
        ...(except.basePower !== undefined
            ? { basePower: except.basePower }
            : {}),
        ...(except.baseToughness !== undefined
            ? { baseToughness: except.baseToughness }
            : {}),
        ...(except.colors ? { colorOverride: except.colors.slice() } : {}),
        ...(except.additionalTypes
            ? { additionalTypes: except.additionalTypes.slice() }
            : {}),
        ...(except.additionalSubtypes
            ? { additionalSubtypes: except.additionalSubtypes.slice() }
            : {}),
        ...(except.additionalSupertypes
            ? { additionalSupertypes: except.additionalSupertypes.slice() }
            : {}),
        ...(except.additionalStaticAbilities
            ? {
                  additionalStaticAbilities:
                      except.additionalStaticAbilities.slice(),
              }
            : {}),
        ...(except.additionalActivatedAbilityIds && abilityCardId
            ? {
                  additionalActivatedAbilities:
                      except.additionalActivatedAbilityIds.map((abilityId) => ({
                          sourceCardId: abilityCardId,
                          abilityId,
                      })),
              }
            : {}),
        ...(except.noManaCost ? { noManaCost: true } : {}),
        ...(except.imagePrintId ? { imagePrintId: except.imagePrintId } : {}),
    };
}

/** An engineering bound, not a rule: a `coinFlipSeries` with no `count` ends
 *  at the first lost flip, which a fair coin reaches with probability 1 — but
 *  a flip whose result an effect fixes (CR 705.3) could win forever, and one
 *  mutation must not spin. 2^-1000 is far below any real chance. */
const UNCAPPED_FLIP_SERIES_LIMIT = 1000;

/** One executor per Op, keyed by Op name. Each executor is a thin adapter
 *  from the declarative Op shape onto exactly one SpellContext primitive —
 *  no game logic lives here (ADR 0045 "one execution path"). Kept in exact
 *  1:1 correspondence with `EFFECT_OP_REGISTRY` by a guard test. */
export const OP_EXECUTORS: {
    [K in EffectOp["op"]]: (
        ctx: SpellContext,
        op: OpOf<K>,
        cursor: Cursor,
        /** The Op after this one in its list. */
        next?: EffectOp
    ) => OpOutcome;
} = {
    // CR 120 — damage to an announced target, the current forEach member, or
    // a relative player.
    dealDamage(ctx, op) {
        const amount = resolveValue(ctx, op.amount);
        // no-op (CR 107.1b): no positive amount to act with.
        if (amount === undefined || amount <= 0) return; // 0 damage is a no-op
        const recipient = damageRecipientOf(ctx, op.to);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!recipient) return;
        // CR 608.2h — the snapshot is taken BEFORE the damage: the damage
        // itself can change the recipient (wither/infect -1/-1 counters, CR
        // 702.80a), and the clause names it as the spell resolved.
        if (op.bind) bindSnapshot(ctx, op.bind, recipient);
        const tallyBefore = op.bindDamagedPlayer
            ? playerDamageTally(ctx)
            : undefined;
        // CR 120.1 — `source` applies to every recipient shape alike: the
        // recipient says nothing about who the SOURCE of the damage is.
        if (op.source) {
            dealDamageSourcedFrom(
                ctx,
                { ...op, source: op.source },
                recipient,
                amount
            );
        } else {
            ctx.dealDamage(
                recipient,
                amount,
                op.unpreventable,
                op.unredirectable,
                undefined,
                op.excessToController
            );
        }
        if (op.bindDamagedPlayer && tallyBefore) {
            bindDamagedPlayer(
                ctx,
                op.bindDamagedPlayer,
                tallyBefore,
                recipient
            );
        }
    },
    // CR 120.3 — deal `amount` damage to every creature / player in the
    // declared set in ONE `dealDamageToEach` call (the primitive fixes the
    // whole recipient set before any damage is dealt), never a per-member
    // walk. `controller` maps onto the primitive's controller-relative scope.
    dealDamageToEach(ctx, op) {
        const amount = resolveValue(ctx, op.amount);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (amount === undefined) return;
        let creatures: boolean | Omit<PermanentFilter, "types"> | undefined;
        if (op.creatures) {
            const filter = toPermanentFilter(ctx, op.creatures.filter);
            // Nothing can match, so the creature half selects nothing; the
            // player half still applies.
            if (filter !== UNMATCHABLE_FILTER) {
                const relation = eachDamageControllerRelation(
                    op.creatures.controller
                );
                creatures = {
                    ...filter,
                    ...(relation ? { controllerRelation: relation } : {}),
                };
            }
        }
        const players =
            op.players === undefined || op.players === "each"
                ? op.players !== undefined
                : eachDamageControllerRelation(op.players);
        ctx.dealDamageToEach(amount, { creatures, players });
    },
    // CR 601.2d / 120.4 — deal `total` damage divided as chosen among the
    // announced target group (`ctx.targets`). The per-target split was chosen at
    // announcement and snapshotted onto the stack item's `targetAmounts`, which
    // the primitive reads; `total` (mirroring `divideAsChosen.total`) is the
    // fallback cap. `"X"` / `"X+1"` resolve against the announced {X} (getX());
    // a text-defined quantity is read through the target-bound reader.
    dealDamageDividedAsChosen(ctx, op) {
        const total =
            op.total === "X"
                ? ctx.getX()
                : op.total === "X+1"
                  ? ctx.getX() + 1
                  : typeof op.total === "object"
                    ? evaluateTargetCountQuantity(ctx, op.total)
                    : op.total;
        // CR 608.2b (issue #2985) — a slot the legality gate blanked is not
        // affected by this part of the effect; the split among the survivors
        // is unchanged (each entry keeps the amount announced against its own
        // object, read back by id inside the primitive).
        ctx.dealDamageDividedAsChosen(legalTargetSlots(ctx.targets), total);
    },
    // CR 601.2d / 122.1 — put `total` counters distributed as chosen among the
    // announced target group, the split read back off the stack item's
    // `targetAmounts` inside the primitive. `bind` records one entry per
    // counter actually put on a creature (its id repeated), the set "each
    // counter you put on a creature this way" iterates.
    distributeCountersAsChosen(ctx, op) {
        const total =
            op.total === "X"
                ? ctx.getX()
                : op.total === "X+1"
                  ? ctx.getX() + 1
                  : op.total;
        // CR 608.2b — a slot the legality gate blanked gets no counters; the
        // survivors keep the amounts announced against them.
        const placed = ctx.distributeCountersAsChosen(
            legalTargetSlots(ctx.targets),
            total,
            op.counter
        );
        if (op.bind === undefined) return;
        const each = Object.entries(placed).flatMap(([id, n]) =>
            Array.from({ length: n }, () => id)
        );
        if (each.length > 0) ctx.noteChoice(op.bind, each);
    },
    // CR 121.1 — draw from the top of the library, one card at a time, through
    // the unified suspend-capable draw seam (ADR 0061). A DETERMINISTIC draw
    // replacement (Enduring Renewal) commits inline; an INTERACTIVE one (Zur's
    // Weirding "any other player may pay 2 life") suspends on a `may-pay`
    // PendingChoice and resumes at the EXACT card. Replay-safe: each iteration's
    // commit is guarded by a per-Op-position, per-index `#draw` progress marker
    // (mirroring `forEach`'s `#forEach:<pos>:` result guard) so a re-walk after
    // a later card's suspend never re-commits an earlier card. A count
    // replacement's resized draw suspends at its exact individual draw
    // (CR 121.2); Miracle's reveal window opens per drawn card (CR 702.94a).
    // Both live in `drawOneCard`.
    draw(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (playerId === undefined) return;
        const count = resolveValue(ctx, op.count);
        // no-op (CR 107.1b): no positive amount to act with.
        if (count === undefined || count <= 0) return;
        const pos = ctx.getScriptCheckpoint() ?? 0;
        for (let i = 0; i < count; i++) {
            if (drawOneCard(ctx, playerId, `${pos}:${i}`, count) === "suspend")
                return "suspend";
        }
    },
    // CR 119.3 — life gain.
    gainLife(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (playerId === undefined) return;
        const amount = resolveValue(ctx, op.amount);
        // no-op (CR 107.1b): no positive amount to act with.
        if (amount === undefined || amount <= 0) return;
        ctx.gainLife(playerId, amount);
    },
    // CR 122.1 — "A counter is a marker placed on an object or player": add
    // counters of one kind to the player. One executor for every player-counter
    // kind (poison / energy / experience), the WRITE half of the pair whose
    // READ half is the `playerCounters` value member (issue #1969).
    addPlayerCounter(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (playerId === undefined) return;
        const amount = resolveValue(ctx, op.amount);
        // no-op (CR 107.1b): no positive amount to act with.
        if (amount === undefined || amount <= 0) return;
        ctx.addPlayerCounters(playerId, op.counter, amount);
    },
    // CR 701.34a (issue #10532) — PROLIFERATE. One `choose-permanents` pick
    // over every permanent and player that has a counter, then one more
    // counter of each kind each chosen one already has.
    proliferate(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (playerId === undefined) return;
        // CR 701.34a — "permanents and/or players that have a counter": every
        // battlefield, both sides (an opponent's -1/-1-countered creature is
        // as choosable as one's own planeswalker).
        const candidateIds = ctx.allPlayerIds.flatMap((pid) =>
            ctx
                .getBattlefieldIds(pid)
                .filter((id) => ctx.getCounterKinds(id).length > 0)
        );
        const candidatePlayerIds = ctx.allPlayerIds.filter((pid) =>
            PLAYER_COUNTER_KINDS.some(
                (kind) => ctx.getPlayerCounters(pid, kind) > 0
            )
        );
        const available = candidateIds.length + candidatePlayerIds.length;
        // no-op (CR 609.3): nothing has a counter, so nothing can be chosen.
        if (available === 0) return;
        const picks = ctx.requestChoice({
            playerId,
            // A fixed choiceId is unique per Op position: the pipeline keys
            // on `step:choiceId` and `step` IS this Op's checkpointed position.
            choiceId: "proliferate",
            kind: "choose-permanents",
            zone: "battlefield",
            allControllers: true,
            candidateIds,
            ...(candidatePlayerIds.length > 0 ? { candidatePlayerIds } : {}),
            // CR 701.34a — "any number": none is a legal choice.
            count: { min: 0, max: available },
            prompt:
                op.prompt ??
                "Proliferate: choose any number of permanents and/or players with counters.",
        });
        if (picks === undefined) return "suspend"; // enqueued — wait
        for (let i = 0; i < picks.length; i++) {
            const id = picks[i];
            if (ctx.allPlayerIds.includes(id)) {
                // CR 122.1 — "of each kind that ... player already has".
                for (let k = 0; k < PLAYER_COUNTER_KINDS.length; k++) {
                    const kind = PLAYER_COUNTER_KINDS[k];
                    if (ctx.getPlayerCounters(id, kind) > 0) {
                        ctx.addPlayerCounters(id, kind, 1);
                    }
                }
                continue;
            }
            // CR 101.3 — a chosen permanent that has left the battlefield
            // since the pick has no kinds left and gets nothing. The kinds are
            // read BEFORE any counter is given, so a replacement that adds a
            // new kind (CR 614.16) does not earn it a second counter here.
            const kinds = ctx.getCounterKinds(id);
            for (let k = 0; k < kinds.length; k++) {
                ctx.addCounter({ type: "permanent", id }, kinds[k], 1);
            }
        }
    },
    // CR 119.3 — life loss (not damage).
    loseLife(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (playerId === undefined) return;
        const amount = resolveValue(ctx, op.amount);
        // no-op (CR 107.1b): no positive amount to act with.
        if (amount === undefined || amount <= 0) return;
        const lostBefore = ctx.getLifeLostThisTurn(playerId);
        ctx.loseLife(playerId, amount);
        if (op.bindLost) {
            ctx.noteChoice(
                op.bindLost,
                writeTaggedNumber(
                    ctx.getLifeLostThisTurn(playerId) - lostBefore
                )
            );
        }
    },
    // CR 701.9a — random discard: `count` cards chosen AT RANDOM from
    // `player`'s hand (Hymn to Tourach, Mind Twist, Gwendlyn Di Corci). The
    // primitive owns the seeded-PRNG selection (deterministic replays); the
    // `discard` Op discards a player-CHOSEN or whole-hand set instead. Skipped
    // when the player is gone (CR 608.2b); an empty hand is a no-op.
    //
    // Optional `bind` (issue #1123, Aether Rift) snapshots the FIRST
    // discarded card as a `"graveyard-card"` object right after the discard —
    // the card is already sitting in the (public) graveyard by construction,
    // so this is a live read, not last-known information (mirrors `lookDistribute`'s
    // post-move `"hand-card"` bind, not `destroy`/`exile`'s pre-move one). A
    // later `if` (`boundMatchesFilter`) can test what was discarded, and a
    // later `moveZone { target: { ref }, to: "battlefield" }` reanimates it
    // straight off the binding via that Op's existing graveyard-source
    // recovery path (issue #1469 — it re-derives the id from ANY snapshot,
    // not just destroy/exile's). Uncaptured when nothing was discarded (an
    // empty hand, CR 608.2b).
    discardAtRandom(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (playerId === undefined) return;
        const count = resolveValue(ctx, op.count);
        // no-op (CR 107.1b): no positive amount to act with.
        if (count === undefined || count <= 0) return;
        const discardedIds = ctx.discardAtRandom(playerId, count);
        if (op.bind && discardedIds.length > 0) {
            bindSnapshot(ctx, op.bind, {
                type: "graveyard-card",
                id: discardedIds[0],
                playerId,
            });
        }
    },
    // CR 400.7 / 607 (issue #1947) — choose a card AT RANDOM from the exile
    // pile linked to $source, and put it into its OWNER's hand (Skyship
    // Weatherlight). A thin declarative skin over `pickRandomCardExiledWith`
    // + `moveCardById`, one execution path (ADR 0045). Skipped (CR 608.2b
    // no-op) when the pile is empty — the official ruling that the ability
    // is still activatable with nothing exiled; it simply does nothing.
    randomExileToHand(ctx) {
        const picked = ctx.pickRandomCardExiledWith(ctx.sourceInstanceId);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!picked) return;
        ctx.moveCardById(picked.ownerId, picked.id, "exile", "hand");
    },
    // CR 609.3 (issue #1702) — choose `count` cards AT RANDOM from a zone
    // pool and bind them; nothing moves. The pool is `choice`'s own
    // (`randomSelectionPool` → `choiceCandidates`), the randomness the seeded
    // PRNG's (`pickAtRandom`), drawn once per pick WITHOUT replacement — so
    // the picked set is uniform over the N-subsets and a replay reproduces
    // it. A short pool yields what it has (CR 609.3); an empty one, or a
    // count that is not positive, binds nothing and later refs skip.
    selectAtRandom(ctx, op) {
        const ownerId = resolvePlayerRef(ctx, op.zoneOwnerId ?? "controller");
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (ownerId === undefined) return;
        const count = resolveValue(ctx, op.count);
        // no-op (CR 107.1b): no positive amount to act with.
        if (count === undefined || count <= 0) return;
        const remaining = randomSelectionPool(ctx, op, ownerId);
        const picks: string[] = [];
        while (picks.length < count) {
            const id = ctx.pickAtRandom(remaining);
            if (id === undefined) break;
            picks.push(id);
            remaining.splice(remaining.indexOf(id), 1);
        }
        if (picks.length > 0) ctx.noteChoice(op.bind, picks);
    },
    // CR 500.7 (issue #686) — schedule an extra turn for `player` (Time
    // Warp). Skipped when the player cannot be resolved (CR 608.2b).
    extraTurn(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (playerId === undefined) return;
        // CR 500.7 — "directly after the specified turn": that player's own
        // next turn when the Op names it, else the turn in progress.
        if (op.after === "their-next-turn") {
            ctx.takeExtraTurnAfterNextTurnOf(playerId, playerId);
            return;
        }
        ctx.takeExtraTurn(playerId);
    },
    // CR 724.1 (issue #8446) — the controller gains control of `player`
    // during that player's next turn. Skipped when the player cannot be
    // resolved (CR 608.2b).
    controlNextTurn(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (playerId === undefined) return;
        ctx.controlPlayerNextTurn(playerId);
    },
    // CR 500.8 (issue #2886) — add one additional combat phase to the turn in
    // progress (Fear of Missing Out: "After this phase, there is an additional
    // combat phase"). No fields and nothing to skip on: an extra phase belongs
    // to the TURN, so there is no player ref that could fail to resolve.
    extraCombat(ctx) {
        ctx.grantExtraCombat();
    },
    // CR 614.10 / 614.10a (issue #1957) — `player` skips their next turn
    // (Waterspout Elemental). Skipped when the player cannot be resolved
    // (CR 608.2b). `ctx.setSkipNextTurn` INCREMENTS the pending count, so two
    // resolutions against the same player accumulate to "skip the next two"
    // rather than collapsing to one (CR 614.10a).
    skipNextTurn(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (playerId === undefined) return;
        ctx.setSkipNextTurn(playerId);
    },
    // CR 601.3a (issue #1057) — impose a turn-scoped per-player "can't cast
    // spells this turn" restriction (Xantid Swarm locks the defending player via
    // `player: "opponent"`; Abeyance, issue #1124, narrows it via `cardTypes`).
    // Skipped when the player is gone (CR 608.2b).
    restrictCasting(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (playerId === undefined) return;
        if (op.fromOutsideHand) {
            ctx.restrictCastingOutsideHand(
                playerId,
                op.duration === "until-next-turn"
                    ? resolvePlayerRef(ctx, "controller")
                    : undefined
            );
            return;
        }
        ctx.restrictSpellCasting(playerId, op.cardTypes, op.excludeCardTypes);
    },
    // CR 602.1 / 605.1a (issue #1124) — impose a turn-scoped per-player "can't
    // activate abilities that aren't mana abilities" restriction (Abeyance).
    // Skipped when the player is gone (CR 608.2b).
    restrictActivation(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (playerId === undefined) return;
        ctx.restrictAbilityActivation(playerId);
    },
    // CR 305.1 / 101.2 (issue #2145) — impose a turn-scoped per-player "can't
    // play lands" restriction (Turf Wound). Skipped when the player is gone
    // (CR 608.2b).
    restrictLandPlay(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (playerId === undefined) return;
        ctx.restrictLandPlay(playerId);
    },
    // CR 119.7 / 611.2a (issue #3239) — "can't gain life for the rest of the
    // game": a player-scoped lock no object carries; `duration: "turn"`
    // (issue #11229) is "this turn", ended at CLEANUP (CR 514.2). Skipped when
    // the player can't be resolved (CR 608.2b) — an uncaptured `$damaged`
    // binding is the "if a player is dealt damage this way" that wasn't.
    restrictLifeGain(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (playerId === undefined) return;
        ctx.restrictLifeGain(playerId, op.duration);
    },
    // CR 305.2 (issue #7220) — grant turn-scoped additional land plays
    // (Explore). Skipped when the player is gone.
    grantExtraLandDrops(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (playerId === undefined) return;
        ctx.grantExtraLandDrops(playerId, op.count);
    },
    // CR 400.11b / 514.2 (issue #9473) — grant turn-scoped plays of a card
    // the player owns from outside the game (Wish). Skipped when the player
    // is gone.
    grantOutsideGamePlays(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (playerId === undefined) return;
        ctx.grantOutsideGamePlays(playerId, op.count);
    },
    // CR 504.1 (issue #1097 — Elfhame Sanctuary) — arm a one-shot "skip your
    // draw step this turn" flag on `player`, consumed the next time
    // `drawStep` (`gre/phases.ts`) reaches them. Skipped when the player is
    // gone (CR 608.2b).
    skipDrawStepThisTurn(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (playerId === undefined) return;
        ctx.skipDrawStepThisTurn(playerId);
    },
    // CR 601.3b (Teferi, Time Raveler +1) — grant a per-player casting-timing
    // permission: `player` may cast spells whose printed types intersect
    // `cardTypes` (omitted = every spell) as though they had flash, until their
    // next turn. Skipped when the player is gone (CR 608.2b).
    grantCastTiming(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (playerId === undefined) return;
        ctx.grantCastTiming(playerId, op.cardTypes);
    },
    // CR 601.2f / 514.2 (issue #3340, Urza, Planeswalker's +2) — install a
    // floating, turn-scoped cost reduction on the spells `player` casts for the
    // rest of the turn, narrowed by an ordinary `SpellFilter`. The Op carries
    // the FIXED-literal member of `CostReductionAmount`; the primitive and the
    // state entry carry the full union, so the floating site shares
    // `resolveCostReduction` with the static one. Skipped when the
    // player is gone (CR 608.2b).
    reduceSpellCostThisTurn(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (playerId === undefined) return;
        // CR 611.2a (issue #9435) — "until YOUR next turn": the expiry is
        // keyed to the resolving ability's controller, not to `player`.
        ctx.reduceSpellCostThisTurn(
            playerId,
            op.amount,
            op.filter,
            op.duration === "until-your-next-turn" ? ctx.controller : undefined
        );
    },
    // CR 609.4b / 118.14 (issue #2890, North Star) — grant `player` a one-shot
    // "for one spell this turn, you may spend mana as though it were mana of
    // any type/color to pay that spell's mana cost" permission. Skipped when
    // the player is gone (CR 608.2b).
    grantSpellManaSubstitution(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (playerId === undefined) return;
        ctx.grantSpellManaSubstitution(playerId, op.breadth);
    },
    // CR 609.4b / 514.2 (issue #3811, False Dawn) — until-end-of-turn,
    // every-cost "spend `from` mana as though it were mana of any color".
    // Skipped when the player cannot be resolved.
    grantManaSubstitution(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (playerId === undefined) return;
        ctx.grantManaSubstitution(playerId, op.from, op.breadth);
    },
    // CR 614.1a / 514.2 (issue #3811, False Dawn) — until-end-of-turn
    // replacement on the coloured mana `player`'s spells and abilities
    // produce. Skipped when the player cannot be resolved.
    replaceManaProductionColor(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (playerId === undefined) return;
        ctx.replaceManaProductionColor(playerId, op.color);
    },
    // CR 601.3 (issue #1149, ADR 0093) — grant the turn-scoped form of the
    // graveyard play permission record (Yawgmoth's Will), sourced by the
    // resolving object. `actions` defaults to BOTH playing lands and casting
    // spells when omitted. Skipped when the player is gone (CR 608.2b).
    grantGraveyardPlay(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (playerId === undefined) return;
        ctx.grantGraveyardPlay(
            playerId,
            ctx.sourceInstanceId,
            op.actions ?? ["play-land", "cast"],
            op.maxManaValue,
            {
                ...(op.cardTypes ? { cardTypes: op.cardTypes } : {}),
                ...(op.additionalCost
                    ? { additionalCost: op.additionalCost }
                    : {}),
                ...(op.entersWithCounter
                    ? { entersWithCounter: op.entersWithCounter }
                    : {}),
            }
        );
    },
    // CR 614 (issue #1145 / #1149) — arm a turn-scoped "if a card would be put
    // into the player's graveyard from anywhere this turn, exile it instead"
    // redirect (Yawgmoth's Will's second clause). Skipped when the player is
    // gone (CR 608.2b).
    armGraveyardRedirect(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (playerId === undefined) return;
        ctx.armGraveyardRedirectThisTurn(playerId);
    },
    // CR 601.3 / 118.9 (issue #1156) — grant cast/play permission (optionally
    // a mana-cost waiver) for the exile card a preceding `choice(zone:
    // "exile")` Op picked. The picked card's CURRENT exile owner (looked up
    // live via `getExileCardOwner`, since it may be an OPPONENT's exile —
    // Dauthi Voidwalker) becomes the primitive's `zoneOwnerId`, so this Op
    // supports a cross-player grant with no extra parameters. Skipped when
    // the player can't be resolved, the picks binding was never captured, or
    // the picked card is no longer in any exile (CR 608.2b).
    grantCastFromExile(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (playerId === undefined) return;
        // CR 607 linked abilities (issue #783) — `{ exiledWithSource: true }`
        // names the card(s) THIS ability's own source permanent exiled and
        // stamped via `linkExileToSource` (Hideaway's "you may play the exiled
        // card", CR 702.75). No player choice and no binding: a `bind` cannot
        // span the two separate resolutions of a linked pair of abilities, and
        // the link is the CR's own answer to "which exiled card". Hideaway links
        // exactly one card, but a source that linked several grants all of them
        // — the link IS the identity, so there is nothing to disambiguate.
        let ids: string[] | undefined;
        if ("exiledWithSource" in op.card) {
            ids = ctx.getCardsExiledWith(ctx.sourceInstanceId).map((c) => c.id);
        } else {
            // CR 608.2c — a picks binding names EVERY card it holds: one for
            // a `choice` of one (Dauthi Voidwalker's "that card"), each card
            // an exile's `bindAll` moved for "you may play those cards".
            ids = resolvePicks(ctx, op.card);
        }
        // no-op (CR 609.3): nothing left to act on; it does what it can.
        if (!ids || ids.length === 0) return;
        const cardInstanceIdList = ids;
        for (let i = 0; i < cardInstanceIdList.length; i++) {
            const cardInstanceId = cardInstanceIdList[i];
            const zoneOwnerId = ctx.getExileCardOwner(cardInstanceId);
            if (zoneOwnerId === undefined) continue;
            ctx.grantCastFromExile(
                cardInstanceId,
                playerId,
                zoneOwnerId,
                op.window,
                op.withoutPayingManaCost ||
                    op.includesLand ||
                    op.costIncrease ||
                    op.manaSubstitution ||
                    op.condition
                    ? {
                          withoutPayingManaCost: !!op.withoutPayingManaCost,
                          includesLand: !!op.includesLand,
                          // CR 601.2f (issue #2383) — the object-scoped tax
                          // half of the grant, stamped on the card so it
                          // outlives the granting permanent.
                          ...(op.costIncrease
                              ? { costIncrease: op.costIncrease }
                              : {}),
                          // CR 609.4b (issue #7228) — the mana-of-any-type
                          // half of the grant, scoped to this one card.
                          ...(op.manaSubstitution
                              ? { manaSubstitution: op.manaSubstitution }
                              : {}),
                          // CR 611.2b (issue #7295) — the board condition,
                          // stamped on the card and re-read at every attempt.
                          ...(op.condition ? { condition: op.condition } : {}),
                      }
                    : undefined
            );
        }
    },
    // CR 601.3 / 118.9 (issue #1344) — grant cast permission
    // (optionally a mana-cost waiver) for a graveyard card. Three selector
    // shapes, all `EffectObjectSelector` members:
    //   - the bare `$each` of a `forEach { set: "graveyard" }` (the mass form,
    //     Case of the Uneaten Feast): that member's snapshot id;
    //   - a bare PICKS ref — the card a preceding Op bound (typically the
    //     just-discarded card from a `choice(kind: "choose-hand-card")` +
    //     `discard` pair, Malcolm);
    //   - an announced TARGET slot (`{ target: n }`, CR 601.2c) — Emry,
    //     Lurker of the Loch's "{T}: Choose target artifact card in your
    //     graveyard." The slot is read through `resolveTargetRef` and must
    //     still hold a `graveyard-card` selection (CR 608.2b — a target that
    //     left the graveyard between announcement and resolution skips the
    //     Op; the primitive itself re-checks graveyard membership too).
    // Always the grantee's OWN graveyard — no cross-player shape (the
    // graveyard-sourced twin of `grantCastFromExile` above,
    // `SpellContext.grantCastFromGraveyard`'s doc). Skipped when the player
    // can't be resolved, the picks binding was never captured, or the named
    // card is no longer in that player's graveyard (CR 608.2b).
    grantCastFromGraveyard(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (playerId === undefined) return;
        let cardInstanceId: string;
        if ("target" in op.card) {
            const selection = resolveTargetRef(ctx, op.card);
            // no-op (CR 608.2b): the object is gone or no longer legal.
            if (selection?.type !== "graveyard-card") return;
            cardInstanceId = selection.id;
        } else if (op.card.ref === EACH_BINDING) {
            const id = readBinding(ctx, op.card.ref)?.[SNAP_ID];
            // no-op (CR 609.3): nothing left to act on; it does what it can.
            if (!id) return;
            cardInstanceId = id;
        } else {
            const ids = resolvePicks(ctx, op.card);
            // no-op (CR 609.3): nothing left to act on; it does what it can.
            if (!ids || ids.length === 0) return;
            cardInstanceId = ids[0];
        }
        ctx.grantCastFromGraveyard(cardInstanceId, playerId, op.window, {
            ...(op.withoutPayingManaCost
                ? { withoutPayingManaCost: true }
                : {}),
            // issue #2380 — "If that spell would be put into your graveyard,
            // exile it instead" (Jace, Telepath Unbound's −3).
            ...(op.exilesOnResolve ? { exilesOnResolve: true } : {}),
            // CR 305.1 / 116.2a — "you may PLAY that card": a land under the
            // grant may be played from the graveyard (Tablet of Discovery).
            ...(op.includesLand ? { includesLand: true } : {}),
        });
    },
    // CR 702.34a (issue #4756) — grant flashback until end of turn to the
    // announced graveyard-card target, cost = its mana cost (the primitive's
    // default when no cost is passed). The slot must still hold a
    // `graveyard-card` selection (CR 608.2b); the primitive re-checks that the
    // card is still in that graveyard and stamps `grantedFlashback`, which the
    // cleanup step clears (CR 514.2).
    // The mass form (Past in Flames) names a `forEach { set: "graveyard" }`
    // member by its bare `$each` ref: the snapshot id, re-found in whichever
    // graveyard holds it now (CR 608.2b — a member that left is skipped).
    grantFlashback(ctx, op) {
        let selection: TargetSelection | undefined;
        if ("target" in op.card) {
            selection = resolveTargetRef(ctx, op.card);
        } else {
            const id = readBinding(ctx, op.card.ref)?.[SNAP_ID];
            const owner = id ? ctx.getGraveyardCardOwner(id) : undefined;
            if (id && owner !== undefined) {
                selection = { type: "graveyard-card", id, playerId: owner };
            }
        }
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (selection?.type !== "graveyard-card") return;
        ctx.grantFlashback(selection);
    },
    // CR 608.2g (issue #1477) — play a card as PART OF this resolution.
    // The whole implementation is `runCastDuringResolution` (below), a named
    // module function rather than an inline method for one reason: the CASCADE
    // Op (CR 702.85a, issue #3216) has to run the IDENTICAL offer → mode → X →
    // additional-cost → target → commit sequence for the card its walk exiled,
    // and ADR 0045 allows exactly one execution path for it, not a second copy.
    castDuringResolution: (ctx, op) => runCastDuringResolution(ctx, op),
    // CR 702.85a (issue #3216) — the CASCADE keyword's whole triggered ability,
    // in three clauses that must run in this order and share one exiled pile:
    // the WALK (exile from the top until a nonland card cheaper than this
    // spell), the free CAST offer, and the random-order BOTTOM tail.
    //
    // Emitted only by `expandCascade` (cards/abilities/cascade.ts) — a card
    // never writes this Op by hand, the `hideaway` arrangement.
    //
    // SUSPENDS on the cast offer, so this executor runs more than once (CR
    // 608.3 — the interpreter checkpoints at this Op and re-enters HERE, not at
    // position 0). Everything that must happen EXACTLY once is keyed under the
    // checkpoint: the walk's exiled ids, and which of them was the hit.
    cascade(ctx, op) {
        const pos = ctx.getScriptCheckpoint() ?? 0;
        const doneKey = `#cascade:${pos}`;
        if (ctx.recallChoice(doneKey) !== undefined) return;
        const playerId = resolvePlayerRef(ctx, op.player);
        // CR 608.2b — the caster is gone; nothing to exile, nothing to bottom.
        if (playerId === undefined) {
            ctx.noteChoice(doneKey, ["pass"]);
            return;
        }

        // CR 702.85a / 202.3 — "this spell's mana value". The cascade trigger
        // was put on the stack ABOVE its own spell (CR 603.3b,
        // `collectSelfCastTriggers`), so the spell is still there while this
        // resolves and `ctx.sourceInstanceId` IS its stack-item id: the value
        // is read live, with the spell's `chosenX` folded in (CR 202.3b),
        // rather than baked in from the printed cost at definition time.
        const threshold = ctx.getManaValue({
            type: "spell",
            id: ctx.sourceInstanceId,
        });

        // PHASE 1 — the walk (once). "Exile cards from the top of your library
        // until you exile a nonland card whose mana value is less than this
        // spell's mana value." Mana values are integers, so "less than N" is
        // `manaValueAtMost: N - 1` on the single filter authority every other
        // hidden-zone selector goes through; a threshold of 0 matches nothing
        // and exiles the whole library, which is what CR 702.85a says happens.
        const exiledKey = `${CASCADE_EXILED_KEY}${pos}`;
        const hitKey = `${CASCADE_HIT_KEY}${pos}`;
        let exiled = ctx.recallChoice(exiledKey);
        let hitId: string | undefined;
        if (exiled === undefined) {
            // Characteristics first, BEFORE anything moves — the same
            // `getLibraryCards` (order-agnostic, for the characteristics) plus
            // ONE `peekLibraryTop` (the only primitive that returns library ids
            // in TOP-DOWN order, which is what "until" means) pair
            // `revealUntilMatch` uses.
            const byId = new Map(
                ctx.getLibraryCards(playerId).map((c) => [c.id, c])
            );
            const ordered = ctx.peekLibraryTop(playerId, byId.size);
            const walked: string[] = [];
            for (let i = 0; i < ordered.length; i++) {
                const id = ordered[i];
                const card = byId.get(id);
                if (card === undefined) continue; // no longer there
                walked.push(id);
                if (
                    matchesCardFilter(ctx, card, {
                        excludeType: "Land",
                        manaValueAtMost: threshold - 1,
                    })
                ) {
                    hitId = id;
                    break; // the walk stops AT the qualifying card, inclusive
                }
            }
            // CR 101.3 — an empty library exiles nothing, casts nothing and
            // bottoms nothing; the ability is a clean no-op that never
            // suspends and never prompts.
            if (walked.length === 0) {
                ctx.noteChoice(doneKey, ["pass"]);
                return;
            }
            // CR 406.3 — cards exiled with cascade are exiled FACE UP and are
            // public information. That is achieved by NOT asking for anything
            // else: exile is an open zone, `moveCardById` strips any private
            // `knownTo` grant on the way in (`PUBLIC_ZONES`, gre/state.ts), and
            // `projectExileCard` shows the real identity to every viewer of a
            // card with no `knownTo`. A `markKnownToAll` here would be dead
            // code — verified by removing it and watching the opponent-view
            // assertion stay green — and `exileFaceDown` (the hideaway /
            // impulse-draw primitive) is the call that WOULD be wrong.
            // `notifyReveal` is the separate, transient "here is what came off
            // the top" dialog, the same one `revealUntilMatch` /
            // `revealTopAndRoute` / `explore` raise.
            ctx.notifyReveal(
                ctx.allPlayerIds.slice(),
                walked,
                ctx.sourceCardId,
                "reveal"
            );
            for (let i = 0; i < walked.length; i++) {
                const id = walked[i];
                ctx.moveCardById(playerId, id, "library", "exile");
            }
            ctx.noteChoice(exiledKey, walked);
            ctx.noteChoice(hitKey, [hitId ?? CASCADE_NO_HIT]);
            exiled = walked;
        } else {
            const recalledHit = ctx.recallChoice(hitKey)?.[0];
            hitId = recalledHit === CASCADE_NO_HIT ? undefined : recalledHit;
        }

        // PHASE 2 — "You may cast that card without paying its mana cost."
        // The offer, the mode / X / additional-cost / target picks and the
        // commit are `runCastDuringResolution` verbatim (ADR 0045 — one
        // execution path): the hit is handed over as an ordinary picks
        // binding, from exile, free. A decline, or a card the CR 601.3a cast
        // gate refuses, leaves it in exile for phase 3 to bottom.
        if (hitId !== undefined) {
            ctx.noteChoice(CASCADE_HIT_BINDING, [hitId]);
            const outcome = runCastDuringResolution(
                ctx,
                {
                    op: "castDuringResolution",
                    player: op.player,
                    card: { ref: CASCADE_HIT_BINDING },
                    source: "exile",
                    free: true,
                },
                threshold
            );
            if (outcome === "suspend") return "suspend";
        }

        // PHASE 3 — "Then put all cards exiled this way that weren't cast on
        // the bottom of your library in a random order." The whole exiled set
        // is offered to the primitive; the one card that WAS cast is no longer
        // in exile and is skipped there (CR 608.2b), so "that weren't cast" is
        // the zone check rather than a second bookkeeping list.
        ctx.putCardsOnBottomInRandomOrder(playerId, exiled, "exile");
        ctx.noteChoice(doneKey, ["done"]);
    },
    // CR 106.1 (issue #850) — add mana to a player's mana pool. A thin
    // declarative skin over the SpellContext primitive `addManaTo`, ONE
    // execution path (ADR 0045): the JSON-pure `mana` map is passed straight
    // through as a CardManaCost (the primitive ignores non-positive amounts and
    // the X/generic slots, CR 106.1). `player` defaults to the resolving
    // controller — a ritual adds to its caster's pool (CR 106.4); an
    // announced-slot or relative player otherwise. Skipped when the player
    // cannot be resolved (CR 608.2b). `persistsUntil` (CR 702.189a, issue
    // #3235) is threaded straight through — the primitive owns the routing
    // decision (fungible pool vs a lifetime-tagged unit), not this Op.
    addMana(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player ?? "controller");
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (playerId === undefined) return;
        // Each entry is a fixed integer or an `EffectValue` read now (a `count`
        // of Islands, a `ref`); an unresolvable or non-positive amount adds
        // nothing (CR 106.1, CR 608.2b).
        const mana: Record<string, number> = {};
        const entries2 = Object.entries(op.mana);
        for (let i = 0; i < entries2.length; i++) {
            const [color, amount] = entries2[i];
            const n = resolveValue(ctx, amount);
            if (n === undefined || n <= 0) continue;
            // CR 607.2d — "of the chosen color" is the colour the source
            // stored as it entered; none stored is no mana (CR 106.5).
            const type =
                color === "chosen"
                    ? chosenColorOf({ chosenModeId: ctx.getChosenModeId() })[0]
                    : color;
            if (type !== undefined) mana[type] = (mana[type] ?? 0) + n;
        }
        // no-op (CR 609.3): nothing left to act on; it does what it can.
        if (Object.keys(mana).length === 0) return;
        ctx.addManaTo(playerId, mana, op.persistsUntil);
    },
    // CR 106.4 (issue #5260) — "that player loses all unspent mana": a thin
    // skin over the SpellContext primitive `drainManaPool`, ONE execution path
    // (ADR 0045). The drained record the primitive returns is dropped — this
    // Op hands the mana to nobody. Skipped when the player cannot be resolved
    // (CR 608.2b).
    drainManaPool(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (playerId === undefined) return;
        ctx.drainManaPool(playerId);
    },
    // CR 106.1b + CR 605.4a — one mana of a type the firing tap produced.
    // The types are the firing PERMANENT_TAPPED event's `manaProduced` entries
    // (the five colours and colorless, never the X slot); one type is no
    // choice, several are an option pick for the recipient as the ability
    // resolves. Skipped when the recipient cannot be resolved (CR 608.2b).
    addManaOfProducedType(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player ?? "controller");
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (playerId === undefined) return;
        const types = producedManaTypes(ctx.triggerEvent);
        // no-op (CR 609.3): the tap produced no mana of any type.
        if (types.length === 0) return;
        const chosen =
            types.length === 1
                ? types[0]
                : ctx.requestOptionChoice({
                      playerId,
                      // `requestOptionChoice` folds this Op's checkpointed
                      // position into the key, so a fixed id is unique.
                      choiceId: PRODUCED_TYPE_CHOICE_ID,
                      options: types.map((type) => ({
                          id: type,
                          label: MANA_TYPE_LABELS[type],
                          ...(type === "C" ? {} : { color: type }),
                      })),
                      prompt: "Add one mana of which type?",
                  });
        if (chosen === undefined) return "suspend"; // enqueued — wait
        if (!types.includes(chosen as ManaType)) {
            unsupportedEffectShape(
                ctx,
                "addManaOfProducedType",
                "a recorded mana type the tap did not produce"
            );
            return;
        }
        ctx.addManaTo(playerId, { [chosen]: 1 });
    },
    // CR 701.8 — destroy, through the replacement layer (regeneration /
    // indestructible / destroy replacements, ADR 0125).
    destroy(ctx, op) {
        const target = resolveObjectRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target) return;
        if (op.bind) bindSnapshot(ctx, op.bind, target);
        // CR 111.7 — a token put into a graveyard is no card there; read
        // before the move, while it is still a permanent.
        const leavesCard =
            op.bindAll !== undefined && !isTokenPermanent(ctx, target.id);
        ctx.destroy(target, { cantBeRegenerated: op.cantBeRegenerated });
        if (op.bindAll === undefined || !leavesCard) return;
        // CR 400.7j — the cards that reached a graveyard, found there: one
        // that was not destroyed, or that a replacement sent elsewhere
        // (CR 614.6), is in none. CR 713.8c — a melded permanent is two cards.
        const cards = [target]
            .concat(ctx.meldGroupPartners(target.id))
            .map(({ id }) => id)
            .filter((id) => ctx.getGraveyardCardOwner(id) !== undefined);
        if (cards.length > 0) ctx.noteChoice(op.bindAll, cards);
    },
    // CR 701.13 — exile to the target's owner's exile zone (CR 406). The
    // snapshot is taken before the move, so "its controller / its power"
    // refs read last-known information (CR 608.2h; Swords to Plowshares).
    exile(ctx, op) {
        const target = resolveObjectRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target) return;
        if (op.bind) bindSnapshot(ctx, op.bind, target);
        ctx.exile(target);
        // CR 607.2a — stamp the card for a linked "exiled with it" ability.
        // No CR 610.3 guard: a source that already left still exiles (the
        // stamp names a departed source, so nothing ever returns it). A
        // replacement that kept the card out of exile leaves nothing to
        // stamp — `linkExileToSource` finds no exile card and no-ops.
        if (op.linkToSource) {
            ctx.linkExileToSource(target.id, ctx.sourceInstanceId);
        }
    },
    // CR 701.65a (issue #3551) — airbend one object: exile it (a spell through
    // the non-counter stack departure, CR 701.6a), then each card's OWNER may
    // cast it for {2} rather than its mana cost while it stays exiled. A card
    // already in exile before the move is a target that left (CR 608.2b), not
    // one this exiled; a token or a copy leaves no card to grant (CR 111.7, CR
    // 707.10a). A melded permanent is two cards exiled this way (CR 713.8e).
    airbend(ctx, op) {
        const target = resolveObjectRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target || target.type === "player") return;
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (ctx.getExileCardOwner(target.id) !== undefined) return;
        if (target.type === "spell") {
            ctx.moveSpellFromStack(target, "exile");
        } else {
            ctx.exile(target);
        }
        const cards = [target].concat(ctx.meldGroupPartners(target.id));
        for (let i = 0; i < cards.length; i++) {
            const { id } = cards[i];
            const ownerId = ctx.getExileCardOwner(id);
            if (ownerId === undefined) continue;
            ctx.grantCastFromExile(id, ownerId, ownerId, "while-exiled", {
                alternativeCost: AIRBEND_CAST_COST,
            });
        }
    },
    // CR 608.2 (issue #1097) — the resolving spell exiles ITSELF instead of
    // going to the graveyard ("Exile ~", Recall / Restock). A thin
    // declarative skin over the single SpellContext primitive `exileSelf`,
    // ONE execution path (ADR 0045). No parameters to resolve — the
    // primitive flags the CURRENTLY-RESOLVING stack item, mirroring
    // `shuffleSelfIntoLibrary`'s design (issue #898) exactly, so
    // `finalizeSpellResolution` reads the flag once resolution completes.
    exileSelf(ctx, op) {
        if (op.encodedOn === undefined) {
            // CR 122.1 — "Exile ~ with N <kind> counters on it" (All Hallow's
            // Eve): the load rides the same flag onto the exile-zone object.
            ctx.exileSelf(undefined, op.withCounters);
            return;
        }
        // CR 702.99a — "you may": nothing chosen, nothing encoded, and the
        // spell goes where it would have gone.
        const creatureId = resolvePicks(ctx, op.encodedOn)?.[0];
        if (creatureId !== undefined)
            ctx.exileSelf(creatureId, op.withCounters);
    },
    // CR 603.7a / 701.13 / ADR 0028 — exile the announced target keyed to
    // `$source`, arming the exile-and-return bundle (O-Ring / Banishing Light /
    // Tawnos's Coffin). The `sourceId` is ALWAYS the resolving source
    // (`ctx.sourceInstanceId`), so the later `returnExiledForSource` on the
    // source's leaves/untaps trigger restores exactly this bundle. Skipped when
    // the target has left the battlefield (CR 608.2b — `resolveObjectRef`
    // returns undefined). `includeAttachments` defaults FALSE (host-only,
    // the O-Ring default) — the primitive's own default is `true`, so this Op
    // passes an EXPLICIT value rather than relying on the primitive default.
    exileWithAttachments(ctx, op) {
        const target = resolveObjectRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target) return;
        // CR 608.2h — the snapshot is taken before the move, so "that
        // creature had power N or less" reads the object as it last existed
        // on the battlefield.
        if (op.bind) bindSnapshot(ctx, op.bind, target);
        ctx.exileWithAttachments(target.id, {
            sourceId: ctx.sourceInstanceId,
            returnTapped: op.returnTapped ?? false,
            includeAttachments: op.includeAttachments ?? false,
            // CR 122.2 (issue #3590) — counters travel back only when the
            // card notes them.
            noteCounters: op.noteCounters ?? false,
            // CR 610.3b — the "until THIS leaves the battlefield" form: the
            // source's departure is the specified event. If it already
            // happened (Banishing Light destroyed in response to its own ETB
            // trigger), the object doesn't move at all — exiling it here would
            // strand it, since the return trigger has already come and gone.
            // CR 607.2a — the printed pair (`untilLeaves: false`) has no
            // duration: the card is exiled for good, and nothing is held.
            ...(op.untilLeaves === false
                ? { linkedReturn: true }
                : { untilEvent: { kind: "source-leaves" } as const }),
        });
        // CR 607.2a — stamp the host for a linked "exiled with this" reader.
        // An exile CR 610.3b refused leaves nothing in exile to stamp.
        if (op.linkToSource) {
            ctx.linkExileToSource(target.id, ctx.sourceInstanceId);
        }
    },
    // CR 603.7a / ADR 0028 — return every exile-and-return bundle held by
    // `$source` (the resolving ability's source). No target, no parameters:
    // the source is always `ctx.sourceInstanceId`. A no-op when nothing is
    // held (the primitive early-returns), so a stale fire is harmless.
    returnExiledForSource(ctx) {
        ctx.returnExiledForSource(ctx.sourceInstanceId);
    },
    // CR 608.2h / 400.7 (issue #2384) — persist an in-script snapshot binding
    // onto the resolving SOURCE permanent, so a LATER, SEPARATE ability of the
    // same source can recall it. Reads the row through `ctx.recallChoice`
    // directly rather than `readBinding`, so only a binding THIS resolution
    // actually captured is persisted (re-persisting an already-recalled row
    // would be a no-op, but the narrower read keeps the write half honest).
    // No-op when the binding was never captured — CR 608.2b, the later
    // recall then finds nothing and its readers skip in turn.
    captureBinding(ctx, op) {
        const row = ctx.recallChoice(op.ref);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (!row) return;
        ctx.captureBinding(op.ref, row);
    },
    // CR 608.2h (issue #2384) — the READ half: restore the row captured on this
    // source into the CURRENT resolution under `bind`, after which every
    // downstream ref (`{ ref: "$x.manaValue" }`, `{ ref: "$x.owner" }`, …)
    // resolves through the ordinary binding path. Nothing captured → nothing
    // bound, and every reader of that binding skips (CR 608.2b) — which is
    // exactly "the ETB found no legal target, so the leave-trigger makes no
    // token".
    recallCapturedBinding(ctx, op) {
        const row = ctx.recallCapturedBinding(op.bind);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (!row) return;
        ctx.noteChoice(op.bind, row);
    },
    // CR 701.3a/701.3c (ADR 0065, issue #1311) — attach $source to the
    // announced target permanent. Only a "permanent" TargetSelection is a
    // legal attach host (the ability's targetRequirement already restricts
    // to "Creature"); any other resolved kind is a no-op.
    //
    // Issue #3248 — an explicit `attachment` attaches THAT object instead of
    // `$source` (Thieving Skydiver: the stolen Equipment onto the Skydiver).
    // CR 701.3b: "If an effect tries to attach an object that isn't an Aura,
    // Equipment, or Fortification to another object or player, the effect
    // does nothing", and an attachment onto an object it couldn't equip /
    // fortify doesn't move (CR 301.5c — an Equipment equips a creature, never
    // itself). Both read the LIVE characteristics (CR 613 layer 4).
    attach(ctx, op) {
        const target = resolveObjectRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target || target.type !== "permanent") return;
        if (op.attachment === undefined) {
            ctx.attachTo(ctx.sourceInstanceId, target.id);
            return;
        }
        const attachment = resolveObjectRef(ctx, op.attachment);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!attachment || attachment.type !== "permanent") return;
        // no-op (CR 701.3b): it can't be attached there, so it doesn't move.
        if (!canAttachTo(ctx, attachment, target)) return;
        ctx.attachTo(attachment.id, target.id);
    },
    // CR 701.3d (ADR 0065, issue #1311) — unattach $source from whatever
    // it's currently attached to. No-op if it isn't attached.
    unattach(ctx) {
        ctx.detachFrom(ctx.sourceInstanceId);
    },
    // CR 400.7 (issue #839 / #677) — a plain zone change. A thin declarative
    // skin over the SpellContext zone-movement primitives, ONE execution path
    // per shape (ADR 0045). Two shapes share the "moveZone" Op name:
    //  - `cards` — the SEARCH half of a tutor/fetch effect: the
    //    ids a `choice(zone: "library" | "hand")` Op picked. A hidden-zone card
    //    has no announced-target form (CR 601.2b), so this shape consumes the
    //    picks binding directly instead of `resolveObjectRef`. `to:
    //    "battlefield"` routes through `putFromLibraryOntoBattlefield` /
    //    `putFromHandOntoBattlefield` (a fetchland / Stoneforge Mystic's
    //    second ability) — `tapped` makes the permanent enter tapped
    //    (Fabled Passage) through the entry funnel (CR 110.5b), so
    //    PERMANENT_ENTERED already reports it; `bind`
    //    (`to: "battlefield"` only)
    //    snapshots the entered permanent so a follow-up Op can act on it — a
    //    haste grant + `delayedTrigger` capture for the SPECIFIC creature
    //    (Sneak Attack's "You may put a creature card from your hand onto the
    //    battlefield. That creature gains haste. Sacrifice it at the
    //    beginning of the next end step."); every other destination routes
    //    through `moveCardById(player, id, from, to)` (a tutor). Skipped when
    //    the binding was never captured (no candidates, CR 608.2b) or the
    //    player cannot be resolved.
    //  - `target` — the current zone is inferred from the
    //    object's kind (a permanent is on the battlefield; a graveyard-card is
    //    in the graveyard), so the Op normally carries no `from`. The ONE
    //    exception is a snapshot `ref` naming an object that has
    //    already LEFT the battlefield ("return each card put into a graveyard
    //    this way" — Sorin, Lord of Innistrad's −6): there is no kind to infer
    //    from, so an explicit `from: "graveyard" | "exile"` re-derives the id
    //    in that zone at execution time, and `tapped` may make the returned
    //    permanent enter tapped (CR 110.5a). Skipped when the
    //    referenced object is gone (CR 608.2b — the spell does as much as it
    //    can), or for a zone pair with no plain-move primitive (a battlefield
    //    permanent to any zone but the hand needs LTB semantics — that is
    //    `destroy`/`exile`, not `moveZone`).
    moveZone(ctx, op) {
        // CR 400.7 (issue #1104) — the FOURTH shape: a filter-driven bulk
        // sweep across one or more zones, no player choice. Checked before
        // the `cards`/whole-zone/target discriminators below (this shape
        // carries neither `cards` nor `target`, but IS distinguished from the
        // whole-zone shape by its `fromZones` array + required `filter`).
        if ("fromZones" in op) {
            const playerId = resolvePlayerRef(ctx, op.player);
            // no-op (CR 101.3): nothing it names resolves, so it is ignored.
            if (playerId === undefined) return;
            const zoneList = op.fromZones;
            const moved: string[] = [];
            for (let j = 0; j < zoneList.length; j++) {
                const zone = zoneList[j];
                // Never the library: the validator refuses it, since a
                // library is searched through a `search-library` choice.
                const cards =
                    zone === "hand"
                        ? ctx.getHandCards(playerId)
                        : zone === "graveyard"
                          ? ctx.getGraveyardCards(playerId)
                          : zone === "exile"
                            ? ctx.getExileCards(playerId)
                            : [];
                for (let k = 0; k < cards.length; k++) {
                    const card = cards[k];
                    if (matchesCardFilter(ctx, card, op.filter)) {
                        ctx.moveCardById(playerId, card.id, zone, op.to);
                        moved.push(card.id);
                    }
                }
            }
            // "Each card exiled this way": only the cards that ARRIVED in
            // `to` (a CR 614 redirect may have sent some elsewhere), the
            // whole-zone shape's `bindAll` contract; uncaptured when none did.
            if (op.bindAll !== undefined) {
                const arrived = new Set(
                    movableZoneCardIds(ctx, playerId, op.to)
                );
                const bound = moved.filter((id) => arrived.has(id));
                if (bound.length > 0) ctx.noteChoice(op.bindAll, bound);
            }
            return;
        }
        if ("cards" in op) {
            const playerId = resolvePlayerRef(ctx, op.player);
            // no-op (CR 101.3): nothing it names resolves, so it is ignored.
            if (playerId === undefined) return;
            const ids = resolvePicks(ctx, op.cards);
            if (!ids) return; // binding never captured — CR 608.2b, skip
            // CR 610.3a / 610.3b — the "until" event already occurred, so the
            // object doesn't move. The validator pins this to `to: "exile"`.
            if (
                op.untilSourceLeaves &&
                ctx.sourceAlreadyLeftBattlefield(ctx.sourceInstanceId)
            ) {
                return;
            }
            // issue #1125 — the tutor-to-top template. `from: "library"` is
            // validator-enforced for this destination: the picked card never
            // left the library (a search only chooses, it doesn't move), so
            // there is nothing to relocate INTO the library first — just
            // reposition it to the front, preserving `ids`' pick order.
            if (op.to === "library-top") {
                ctx.putLibraryCardsOnTop(playerId, ids);
                return;
            }
            // CR 401.4 (issue #11071) — "put the rest on the bottom of your
            // library in a random order": `ids` is a looked-at window, and
            // the primitive lifts only those STILL in the library (a card an
            // earlier Op put onto the battlefield is no longer "the rest"),
            // re-placing them at the bottom in a seeded order and clearing
            // their knowledge (the order is unwitnessed, ADR 0026). `from:
            // "library"` is validator-enforced.
            if (op.to === "library-bottom-random") {
                ctx.putCardsOnBottomInRandomOrder(playerId, ids, "library");
                return;
            }
            // CR 110.2a — "under your control": the effect names the
            // controller; omitted, the card enters under `player`'s.
            const controllerId = op.controller
                ? resolvePlayerRef(ctx, op.controller)
                : undefined;
            // no-op (CR 101.3): nothing it names resolves, so it is ignored.
            if (op.controller && controllerId === undefined) return;
            // CR 603.7c + CR 608.2c — `bindCount`: the picked cards this move
            // put into `to`. A card no longer in `from` is not moved, see
            // CR 400.7; one a replacement sent elsewhere did not arrive, see
            // CR 614.1; neither counts. The validator pins `to` to a plain
            // zone and `from` to one zone.
            const countedFrom =
                op.bindCount !== undefined && op.from !== "hand-or-graveyard"
                    ? new Set(movableZoneCardIds(ctx, playerId, op.from))
                    : null;
            for (let j = 0; j < ids.length; j++) {
                const id = ids[j];
                if (op.to === "battlefield") {
                    // `from: "graveyard"` (issue #680) reanimates each picked
                    // card under ITS OWN owner's control (`playerId` — the
                    // `choice` Op's chooser, which for a "puts a card from
                    // THEIR graveyard" pick is always that same owner: Exhume,
                    // Titania), mirroring the `target`-shape's reanimation.
                    // `from: "exile"` (issue #1570) is the same reanimation,
                    // sourced from an exile zone instead — the same primitive
                    // the `target`-shape's departed-object return already uses.
                    // CR 110.5b — "tapped" rides the entry funnel (authored
                    // entry), so PERMANENT_ENTERED already reports it.
                    const authoredEntry = op.tapped
                        ? { entersTapped: true }
                        : undefined;
                    // CR 122.6 — "with an additional +1/+1 counter on
                    // it": placed inside the entry funnel, before the
                    // PERMANENT_ENTERED notification.
                    const entryCounters = op.entersWithCounters;
                    const reanimateOpts = {
                        ...(authoredEntry ? { authoredEntry } : {}),
                        ...(entryCounters ? { entryCounters } : {}),
                        // CR 614.12 — the picked cards enter at once.
                        enteringTogether: ids,
                    };
                    // CR 400.1 — a two-zone pick ("from your hand or
                    // graveyard") enters from whichever of the two zones
                    // holds the card now; in neither, it is a new object (CR 400.7).
                    const from =
                        op.from === "hand-or-graveyard"
                            ? ctx
                                  .getHandCards(playerId)
                                  .some((c) => c.id === id)
                                ? "hand"
                                : "graveyard"
                            : op.from;
                    const entered =
                        from === "hand"
                            ? ctx.putFromHandOntoBattlefield(
                                  playerId,
                                  id,
                                  authoredEntry,
                                  ids,
                                  entryCounters
                              )
                            : from === "graveyard" || from === "exile"
                              ? ctx.returnToBattlefield(
                                    playerId,
                                    id,
                                    from,
                                    controllerId,
                                    reanimateOpts
                                )
                              : ctx.putFromLibraryOntoBattlefield(
                                    playerId,
                                    id,
                                    {
                                        ...reanimateOpts,
                                        ...(controllerId
                                            ? { controllerId }
                                            : {}),
                                    }
                                );
                    // issue #1151 (closing #1120 gap 3) — snapshot the
                    // permanent that just entered so a follow-up Op (a haste
                    // grant, a `delayedTrigger` capture) can act on it. The
                    // picked-card idiom this shape serves is always a
                    // `count: { min: 0, max: 1 }` choice (validator note
                    // above), so `ids` holds at most one entry in practice;
                    // a hypothetical multi-pick script would simply have this
                    // binding overwritten to the LAST entered permanent.
                    if (entered && op.bind) {
                        bindSnapshot(ctx, op.bind, {
                            type: "permanent",
                            id,
                        });
                    }
                } else {
                    // CR 406.3 — "exile it face down" after a search: the
                    // controller looked at the card as they searched, so they
                    // stay its one knower while it remains exiled.
                    if (
                        op.faceDown === true &&
                        op.to === "exile" &&
                        op.from === "library"
                    ) {
                        ctx.exileFaceDown(
                            playerId,
                            id,
                            op.from,
                            ctx.controller,
                            "face-down-exile"
                        );
                    } else if (op.from !== "hand-or-graveyard") {
                        // The two-zone source enters the battlefield only
                        // (validator-enforced); it has no plain move.
                        ctx.moveCardById(playerId, id, op.from, op.to);
                    }
                    // CR 400.7 / 607 (issue #1947) — link each just-exiled
                    // card back to this ability's OWN source so a later
                    // "choose a card exiled with ~" ability can name exactly
                    // this pile (`getCardsExiledWith` /
                    // `pickRandomCardExiledWith`) — the same link `hideaway`
                    // stamps for its single exiled card, generalized here to
                    // an arbitrary-count tutor sweep (Skyship Weatherlight).
                    if (op.to === "exile" && op.linkToSource) {
                        ctx.linkExileToSource(id, ctx.sourceInstanceId);
                    }
                    // CR 608.2h / 400.2 (issue #10557) — snapshot the card
                    // that just landed in exile, a public zone, so a follow-up
                    // Op can name "the exiled card" (`createTokenCopy`'s
                    // `source`). Bound only when the card actually arrived: a
                    // replacement that sent it elsewhere leaves the binding
                    // uncaptured and every reader skips — "If you do".
                    if (op.to === "exile" && op.bind) {
                        const exiledOwner = ctx.getExileCardOwner(id);
                        if (exiledOwner !== undefined) {
                            bindSnapshot(ctx, op.bind, {
                                type: "graveyard-card",
                                id,
                                playerId: exiledOwner,
                            });
                        }
                    }
                }
            }
            if (
                op.bindCount !== undefined &&
                countedFrom !== null &&
                op.to !== "battlefield"
            ) {
                const arrived = new Set(
                    movableZoneCardIds(ctx, playerId, op.to)
                );
                let moved = 0;
                for (let j = 0; j < ids.length; j++) {
                    if (countedFrom.has(ids[j]) && arrived.has(ids[j])) moved++;
                }
                ctx.noteChoice(op.bindCount, writeTaggedNumber(moved));
            }
            return;
        }
        // CR 400.7 (issue #1279) — the THIRD shape: a bulk whole-zone move.
        // Discriminated from the `target`-shape below by the absence of
        // `target` (this shape carries `player`/`from` instead). A thin
        // declarative skin over `ctx.moveZone`, which already moves the
        // ENTIRE zone with no card selector.
        if (!("target" in op)) {
            const playerId = resolvePlayerRef(ctx, op.player);
            // no-op (CR 101.3): nothing it names resolves, so it is ignored.
            if (playerId === undefined) return;
            // issue #4302 — `bindCount` records how many cards this move takes
            // out of `from`, read BEFORE the move (afterwards the zone is
            // empty). A `from === to` move is a no-op in the primitive, so it
            // moves nothing and binds 0. An empty zone binds 0 as well: "that
            // many" is then a legal zero, not a skipped Op.
            if (op.bindCount !== undefined) {
                ctx.noteChoice(
                    op.bindCount,
                    writeTaggedNumber(
                        op.from === op.to
                            ? 0
                            : movableZoneSize(ctx, playerId, op.from)
                    )
                );
            }
            // issue #3812 — the ids the move is about to take, read BEFORE it
            // (afterwards the zone is empty). A `from === to` move takes none.
            const movedIds =
                op.faceDown || op.bindAll !== undefined
                    ? op.from === op.to
                        ? []
                        : movableZoneCardIds(ctx, playerId, op.from)
                    : [];
            if (op.faceDown && op.to === "exile" && op.from !== "exile") {
                // CR 406.3 — "exiles all cards from their hand FACE DOWN":
                // one face-down exile per card, with NO knower. The oracle
                // grants no look, so no player may examine them — the owner
                // included — until they leave exile.
                for (let j = 0; j < movedIds.length; j++) {
                    const id = movedIds[j];
                    ctx.exileFaceDown(
                        playerId,
                        id,
                        op.from,
                        null,
                        "face-down-exile"
                    );
                }
            } else {
                ctx.moveZone(playerId, op.from, op.to);
            }
            // The moved set as a PICKS binding (`mill.bindAll`'s shape, issue
            // #2600) — left uncaptured when nothing moved.
            // Only cards that actually ARRIVED in `to` (a CR 614 redirect may
            // have sent some elsewhere) — `mill.bindAll`'s own contract.
            const arrived = new Set(movableZoneCardIds(ctx, playerId, op.to));
            const bound = movedIds.filter((id) => arrived.has(id));
            if (op.bindAll !== undefined && bound.length > 0) {
                ctx.noteChoice(op.bindAll, bound);
            }
            return;
        }
        // issue #1469 — the RETURN-A-DEPARTED-OBJECT shape. An explicit `from`
        // says the ref names an object that has ALREADY left the battlefield
        // ("return each card put into a graveyard THIS WAY" — Sorin, Lord of
        // Innistrad's −6), so its zone can NOT be inferred from the snapshot's
        // kind. Skip the battlefield-scoped resolution entirely and re-derive
        // the id in `from` at execution time: a target that survived the
        // preceding `destroy` (indestructible / regenerated) is still ON the
        // battlefield and must NOT be "returned" (it never left, CR 608.2b) —
        // resolving it as a permanent first would be exactly that mistake.
        //
        // CR 404.3 (issue #1967) — the FIFTH shape: a DETERMINISTIC positional
        // pick out of the ordered graveyard ("the top creature card of your
        // graveyard" — Shallow Grave, Corpse Dance). It rides the `target`
        // field like the announced-slot shape, but its value is an
        // `EffectZonePositionSelector` (`{ zone, position, filter?, player? }`)
        // rather than a slot/ref, so the battlefield-scoped `resolveObjectRef`
        // path below never applies to it — resolve it here and let the shared
        // graveyard-card executor do the actual move.
        const positional =
            "zone" in op.target
                ? (op.target as EffectZonePositionSelector)
                : undefined;
        // CR 607 (issue #1319 foundation, generalized #1323) — the SIXTH
        // shape: `target` is the linked-exile selector rather than a
        // slot/ref/positional pick. Like the positional shape, resolve it
        // here and let the shared graveyard-card executor below do the
        // actual move — `resolveExiledWithSource` already returns the
        // shared `"graveyard-card"` carrier, and its owner is re-derived as
        // "exile" by that executor's own existing fallback (the card is
        // never actually found in any graveyard).
        const exiledWithSource =
            !positional && "exiledWithSource" in op.target
                ? (op.target as EffectExiledWithSourceSelector)
                : undefined;
        const explicitFrom =
            !positional && !exiledWithSource && "from" in op
                ? op.from
                : undefined;
        let target = positional
            ? resolveGraveyardPosition(ctx, positional)
            : exiledWithSource
              ? resolveExiledWithSource(
                    ctx,
                    "filter" in op ? op.filter : undefined
                )
              : explicitFrom
                ? undefined
                : resolveObjectRef(ctx, op.target as EffectObjectSelector);
        // The zone the recovered card was actually found in — always the
        // graveyard on the historical inferred path, `op.from` on the #1469
        // explicit path.
        let recoveredZone: "graveyard" | "exile" = "graveyard";
        // Graveyard-source recovery (CR 400.7): `resolveObjectRef` is
        // battlefield-scoped, so a ref to a card sitting in a graveyard resolves
        // to undefined. `moveZone` is the only Op whose graveyard → battlefield
        // branch can act on it, so recover the graveyard-card selection here from
        // the ref's id — the source reanimating itself (Ashen Ghoul's `$source`,
        // issue #737) or a `forEach { set: "graveyard" }` member reanimating
        // (`$each`, issue #1056 — Replenish, Living Death).
        if (!positional && !exiledWithSource && !target && "ref" in op.target) {
            // `$source` recovery is unconditional (Ashen Ghoul, issue #737): its
            // source genuinely sits in a graveyard. A GENERAL ref (a forEach
            // graveyard member's `$each`, issue #1056) is recovered ONLY for a
            // reanimation (`to: "battlefield"`) — the sole destination a bulk
            // graveyard sweep uses. This matters because instance ids are
            // PRESERVED when a permanent dies to the graveyard: without the
            // `to === "battlefield"` guard, a `moveZone { ref, to: "hand" }`
            // over a permanents-set whose member died mid-resolution would
            // wrongly follow that (now distinct, CR 400.7) object into the
            // graveyard and bounce it. The guard keeps that path a CR 608.2b skip.
            // An explicit graveyard `from` lifts it: the script DECLARES the
            // object departed, so following it is the instruction, not a
            // mistake ("When the creature dies this turn, exile the
            // creature", CR 603.7a).
            const isSource = op.target.ref === "$source";
            if (
                isSource ||
                op.to === "battlefield" ||
                explicitFrom === "graveyard"
            ) {
                const gid = isSource
                    ? ctx.sourceInstanceId
                    : readBinding(ctx, op.target.ref)?.[SNAP_ID];
                if (gid !== undefined) {
                    // CR 702.49a (issue #2390) — the HAND source, reachable
                    // ONLY through an explicit `from: "hand"`. Declared rather
                    // than inferred on purpose: the three shipped cards that
                    // reanimate their own `$source` (Ashen Ghoul,
                    // `ice/black.cards.ts`; Sword of the Meek, `fut/colorless.cards.ts`;
                    // Otharri, Suns' Glory, `onc/multicolor.cards.ts`) name no
                    // `from` at all, and a fallback that merely checked "not
                    // in a graveyard or exile" would find their card in HAND
                    // if it moved there while the ability was on the stack and
                    // put it onto the battlefield — CR 400.7 makes that a new
                    // object the ability must do nothing to, and it correctly
                    // no-ops today.
                    if (explicitFrom === "hand") {
                        const handOwner = ctx.controller;
                        if (
                            ctx
                                .getHandCards(handOwner)
                                .some((c) => c.id === gid)
                        ) {
                            target = {
                                type: "hand-card",
                                id: gid,
                                playerId: handOwner,
                            };
                        }
                    } else {
                        // issue #1469 — `from: "exile"` re-derives the departed
                        // object in an EXILE zone instead (an `exile` Op's own
                        // bind, or a `graveyardDestinationFor` replacement that
                        // redirected the dying permanent to exile — in which case
                        // a `from: "graveyard"` return correctly finds nothing).
                        const zone =
                            explicitFrom === "exile" ? "exile" : "graveyard";
                        const owner =
                            zone === "exile"
                                ? ctx.getExileCardOwner(gid)
                                : ctx.getGraveyardCardOwner(gid);
                        if (owner !== undefined) {
                            recoveredZone = zone;
                            // The `graveyard-card` carrier is the generic
                            // "card sitting in a non-battlefield zone" selection
                            // shape; `recoveredZone` is what the move below acts
                            // on, so an exile-sourced return is not mis-zoned.
                            target = {
                                type: "graveyard-card",
                                id: gid,
                                playerId: owner,
                            };
                        }
                    }
                }
            }
        }
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target) return;
        if (target.type === "permanent") {
            // Battlefield source (CR 110). The bounce-to-hand pair (CR 400.7)
            // and the positional library insert (issue #1726) both route
            // through LTB-aware primitives; other destinations from the
            // battlefield are skipped (destroy/exile are their own Ops).
            if (op.to === "hand") {
                if (op.bind) bindSnapshot(ctx, op.bind, target);
                ctx.returnToHand(target);
            } else if (op.to === "library" || op.to === "library-top") {
                // issue #1726 — "put target … into its owner's library third
                // from the top" (Teferi, Hero of Dominaria's −3). An omitted
                // `position` puts the permanent on TOP (the "put on top of
                // its owner's library" default), which is also what
                // `to: "library-top"` (issue #2713) names from the
                // battlefield: the same primitive, position 1, so a
                // battlefield source never needs the repositioning pass the
                // graveyard/exile branch below performs.
                const position = resolveLibraryPosition(
                    ctx,
                    "position" in op ? op.position : undefined
                );
                if (position === undefined) return; // CR 608.2b — unresolvable
                if (op.bind) bindSnapshot(ctx, op.bind, target);
                ctx.putIntoLibraryFromBattlefield(target, position);
            } else if (op.to !== "battlefield" && "target" in op.target) {
                // An ANNOUNCED battlefield slot to the graveyard or exile
                // needs the LTB-aware `destroy` / `sacrifice` / `exile` Op;
                // this executor has no such move, so the script asks for
                // something the engine cannot do. The validator refuses the
                // statically-battlefield `ref` form at authoring time.
                unsupportedEffectShape(
                    ctx,
                    "moveZone",
                    `a battlefield permanent to "${op.to}"`
                );
            }
            // A ref (or `to: "battlefield"`) that lands here may name an
            // object that left and came back (instance ids survive a zone
            // change), a new object the script cannot mean (CR 400.7), so
            // at resolution it stays a no-op.
            return;
        }
        if (target.type === "hand-card") {
            // CR 702.49a (issue #2390) — hand → battlefield, the ONLY
            // destination this carrier accepts here (the shape's doc says
            // why). `putFromHandOntoBattlefield` is the same free zone change
            // the `cards` shape's `from: "hand"` branch uses, so it consumes no
            // land drop and fires ETB triggers normally (CR 603.6).
            const owner = target.playerId;
            if (op.to !== "battlefield") {
                // Only a declared `from: "hand"` asks this executor to move a
                // hand card; a ref that found its object in hand followed it
                // there: no-op (CR 400.7), it is a new object.
                if (explicitFrom === "hand") {
                    unsupportedEffectShape(
                        ctx,
                        "moveZone",
                        `a hand card to "${op.to}"`
                    );
                }
                return;
            }
            // no-op (CR 608.2b): the object is gone or no longer legal.
            if (owner === undefined) return;
            // CR 508.4 / 110.5b — "tapped and attacking" is HOW it enters, so
            // both riders go into the entry funnel and the permanent is tapped
            // and attacking before PERMANENT_ENTERED is announced. The effect
            // specifies the defender (CR 702.49c): the permanent's own
            // `enterAttackingTarget` stamp, never an as-enters choice.
            const attacking = "attacking" in op && op.attacking === true;
            const authoredEntry =
                op.tapped || attacking
                    ? {
                          ...(op.tapped ? { entersTapped: true } : {}),
                          ...(attacking
                              ? {
                                    entersAttacking: true,
                                    attackTargetSpecified: true,
                                }
                              : {}),
                      }
                    : undefined;
            const entered = ctx.putFromHandOntoBattlefield(
                owner,
                target.id,
                authoredEntry
            );
            if (!entered) return; // CR 608.2b — a staging redirect or a
            // card no longer in hand
            if (op.bind) {
                bindSnapshot(ctx, op.bind, {
                    type: "permanent",
                    id: target.id,
                });
            }
            return;
        }
        if (target.type === "graveyard-card") {
            const owner = target.playerId;
            if (owner === undefined) return; // CR 608.2b — zone owner unknown
            // issue #1401 — the "blink" shape: `resolveObjectRef`'s own
            // exile-zone fallback (above) resolves an `exile` Op's bind
            // directly, with no explicit `from`, so `recoveredZone` is still
            // sitting at its "graveyard" default. Re-derive it from where the
            // card is ACTUALLY sitting so `returnToBattlefield`/`moveCardById`
            // below target the right pile — a real graveyard-card target
            // (the historical inferred/#1469-explicit paths) leaves this a
            // no-op since it's already found there.
            if (
                recoveredZone === "graveyard" &&
                ctx.getGraveyardCardOwner(target.id) === undefined &&
                ctx.getExileCardOwner(target.id) !== undefined
            ) {
                recoveredZone = "exile";
            }
            // CR 303.4f / 303.4g — "attached to that creature": the effect
            // specifies the Aura's host. A host that is no longer on the
            // battlefield leaves the Aura where it is (nothing to enchant).
            let attachToId: string | undefined;
            if (op.to === "battlefield" && "attachTo" in op && op.attachTo) {
                const host = resolveObjectRef(ctx, op.attachTo);
                // no-op (CR 608.2b): the object is gone or no longer legal.
                if (host?.type !== "permanent") return;
                attachToId = host.id;
            }
            // Snapshot BEFORE the move (issue #680) — a later `ref` reads the
            // reanimated card's mana value even after it changes zone/id
            // context (Reanimate: "lose life equal to that card's mana
            // value", CR 608.2h last-known information).
            if (op.bind) bindSnapshot(ctx, op.bind, target);
            if (op.to === "battlefield") {
                // Reanimation (CR 400.7 — graveyard → battlefield). `owner`
                // stays the source pile's owner (CR 800.4a); the new
                // controller defaults to that owner (Resurrection, Hell's
                // Caretaker) but an explicit `op.controller` (issue #680)
                // redirects it — Reanimate / Hymn of Rebirth's "under your
                // control".
                const controllerId = op.controller
                    ? resolvePlayerRef(ctx, op.controller)
                    : undefined;
                // no-op (CR 101.3): nothing it names resolves, so it is ignored.
                if (op.controller && controllerId === undefined) return;
                // CR 205.1a / 613.1d / 603.6a (issue #2993) — `entersAs` makes
                // the permanent ENTER with that type line ("return it to the
                // battlefield. It's an enchantment. (It's not a creature.)").
                // Handed to the primitive rather than applied by a trailing
                // `setCardTypes`: the entry-side CR 400.7 reset wipes a line
                // set before the move, and a line set AFTER it arrives too late
                // for `emitPermanentEntered` — the event then announced a
                // creature that was never on the battlefield as one.
                //
                // CR 122.6 / 614.1c (issue #1372) — `entersWithCounters` ("with a
                // -1/-1 counter on it", Persist) rides the same way, for the
                // same reason: a trailing `counters` Op lands after the entry
                // event, so the permanent would be announced without them.
                const attacking = "attacking" in op && op.attacking === true;
                const entersAs =
                    "entersAs" in op && op.entersAs ? op.entersAs : undefined;
                // CR 205.1b / 613.4b — the additive twin, same seam.
                const entersAlsoAs =
                    "entersAlsoAs" in op && op.entersAlsoAs
                        ? op.entersAlsoAs
                        : undefined;
                const entryCounters =
                    "entersWithCounters" in op && op.entersWithCounters
                        ? op.entersWithCounters
                        : undefined;
                ctx.returnToBattlefield(
                    owner,
                    target.id,
                    recoveredZone,
                    controllerId,
                    entersAs ||
                        entersAlsoAs ||
                        attachToId !== undefined ||
                        entryCounters ||
                        op.tapped ||
                        attacking
                        ? {
                              // CR 110.5b + CR 508.4 — enter tapped, and
                              // attacking, inside the entry funnel. The effect
                              // names no defender, so its controller chooses
                              // one as it enters.
                              ...(op.tapped || attacking
                                  ? {
                                        authoredEntry: {
                                            ...(op.tapped
                                                ? { entersTapped: true }
                                                : {}),
                                            ...(attacking
                                                ? { entersAttacking: true }
                                                : {}),
                                        },
                                    }
                                  : {}),
                              ...(entersAs ? { entersAs } : {}),
                              ...(entersAlsoAs ? { entersAlsoAs } : {}),
                              ...(attachToId !== undefined
                                  ? { attachTo: attachToId }
                                  : {}),
                              ...(entryCounters ? { entryCounters } : {}),
                          }
                        : undefined
                );
                return;
            }
            // A plain graveyard/exile → hand/library/exile/graveyard move by
            // id (Raise Dead, Grave Robbers). `battlefield` was handled
            // above, so the destination here is a MovableZone; `recoveredZone`
            // (re-derived above) is the source, not a hardcoded "graveyard".
            // issue #2713 — `to: "library-top"` ("put target creature card
            // from your graveyard on top of your library", Volrath's
            // Stronghold). The generic library leg of `moveCardById` PUSHES,
            // i.e. bottoms the card (`library[0]` is the top), so the move is
            // followed by a reorder. Not `putLibraryCardsOnTop`, the two-step
            // Doomsday (`wth/black.cards.ts`) performs imperatively: that one
            // narrows the position to its controller, and this placement is
            // made in full view (ADR 0026), as `moveCardById` just stamped it.
            if (op.to === "library-top") {
                ctx.moveCardById(owner, target.id, recoveredZone, "library");
                const rest = ctx
                    .peekLibraryTop(owner, Number.MAX_SAFE_INTEGER)
                    .filter((id) => id !== target.id);
                ctx.reorderLibraryTop(owner, [target.id].concat(rest));
                ctx.markKnown(owner, [target.id], owner);
                return;
            }
            ctx.moveCardById(owner, target.id, recoveredZone, op.to);
            // CR 400.7 / 607 (issue #1947, generalized #1323) — link the
            // just-exiled card back to this ability's OWN source so a LATER
            // "put a card exiled with ~ onto the battlefield" ability can
            // name exactly this card (`getCardsExiledWith` / this Op's own
            // `exiledWithSource` target shape above) — the single-target
            // twin of the `cards`-shape's own `linkToSource` (Emperor of
            // Bones: "exile up to one target card from a graveyard", later
            // "a creature card exiled with this creature").
            if (op.to === "exile" && "linkToSource" in op && op.linkToSource) {
                ctx.linkExileToSource(target.id, ctx.sourceInstanceId);
            }
        }
    },
    // CR 613.4c (issue #840) — a temporary P/T modification expiring at a phase
    // boundary (layer 7c). A thin declarative skin over `addTemporaryPTBuff`,
    // ONE execution path (ADR 0045). `power`/`toughness` are SIGNED (a negative
    // is a shrink — Weakness; a zero is a one-sided pump — +1/+0), so unlike
    // the damage/draw amounts this executor does NOT skip on a non-positive
    // value. Skipped only when the target is gone (CR 608.2b — the target left
    // the battlefield; `resolveObjectRef` returns undefined) or a `ref`/`count`
    // value cannot be resolved (its binding was never captured).
    pump(ctx, op) {
        const target = resolveObjectRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target) return;
        const power = resolveValue(ctx, op.power);
        const toughness = resolveValue(ctx, op.toughness);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (power === undefined || toughness === undefined) return;
        ctx.addTemporaryPTBuff(target, power, toughness, op.duration);
    },
    // CR 122 (issue #841) — put or remove counters on a permanent. A thin
    // declarative skin over `addCounter` / `removeCounter`, ONE execution path
    // (ADR 0045). Skipped when the target is gone (CR 608.2b — the permanent
    // left the battlefield; `resolveObjectRef` returns undefined) or a
    // `ref`/`count` value cannot be resolved (its binding was never captured).
    // The primitives themselves no-op a non-positive count and clamp a remove
    // to the counters present (CR 122.6).
    counters(ctx, op) {
        const target = resolveObjectRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target) return;
        const count = resolveValue(ctx, op.count);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (count === undefined) return;
        let moved: number;
        if (op.action === "add") {
            // CR 614.16 — a counter-placement replacement may change how many
            // land, so "put this way" is the difference the placement made.
            const before = ctx.getCounterCount(target, op.counter);
            ctx.addCounter(target, op.counter, count);
            moved = ctx.getCounterCount(target, op.counter) - before;
        } else {
            // CR 609.3 — clamped to the counters present.
            moved = ctx.removeCounter(target, op.counter, count);
        }
        // issue #1368 — "for each counter removed this way": the count the
        // Op actually moved, readable by a later `{ ref }` (a `forEach
        // { set: "times" }` count). Read now, since afterwards a `{ counters
        // }` value sees only what is left.
        if (op.bindCount !== undefined) {
            ctx.noteChoice(op.bindCount, writeTaggedNumber(Math.max(0, moved)));
        }
    },
    // CR 122.1 (issue #14340) — one counter of a kind the controller picks
    // among those present (CR 608.2d). A thin declarative skin over
    // `getCounterKinds` + `requestOptionChoice` + `removeCounter`, ONE
    // execution path (ADR 0045). One kind is no choice; the Op re-runs on
    // resume and reads the stored pick back, so nothing is removed twice.
    removeAnyCounter(ctx, op) {
        const target = resolveObjectRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target || target.type !== "permanent") return;
        const kinds = ctx.getCounterKinds(target.id);
        const kind =
            kinds.length <= 1
                ? kinds[0]
                : ctx.requestOptionChoice({
                      playerId: ctx.controller,
                      // `requestOptionChoice` folds this Op's checkpointed
                      // position into the key, so a fixed id is unique.
                      choiceId: COUNTER_KIND_CHOICE_ID,
                      options: kinds.map((id) => ({
                          id,
                          label: `${id} counter`,
                      })),
                      prompt: "Remove which counter?",
                  });
        if (kind === undefined && kinds.length > 1) return "suspend"; // enqueued — wait
        // CR 609.3 — no counter on it: nothing is removed.
        const removed =
            kind === undefined ? 0 : ctx.removeCounter(target, kind, 1);
        if (op.bindCount !== undefined) {
            ctx.noteChoice(op.bindCount, writeTaggedNumber(removed));
        }
    },
    // CR 122.5 / 122.8 (issue #11428) — every counter of every kind from
    // `source` onto `onto`. A thin declarative skin over `getCounters` +
    // `removeCounter` / `addCounter`, ONE execution path (ADR 0045).
    moveCounters(ctx, op) {
        const onto = resolveObjectRef(ctx, op.onto);
        // no-op (CR 608.2b): the receiving permanent is gone.
        if (!onto || onto.type !== "permanent") return;
        if ("departed" in op.source) {
            // CR 122.8 — the departed object has no counters to move (CR
            // 122.2); the same number of each kind it LEFT WITH is put on
            // `onto` (its last-known information, CR 603.10a / 608.2h).
            const id = departedObjectId(ctx.triggerEvent);
            if (id === undefined) return;
            const had = ctx.getCounters({ type: "permanent", id });
            const kinds = Object.keys(had);
            for (let i = 0; i < kinds.length; i++) {
                const n = had[kinds[i]!]!;
                if (n > 0) ctx.addCounter(onto, kinds[i]!, n);
            }
            return;
        }
        const from = resolveObjectRef(ctx, op.source);
        // CR 122.5 — a move off an object that is gone, or onto itself, is
        // not possible: nothing is removed and nothing is put.
        if (!from || from.type !== "permanent" || from.id === onto.id) return;
        const had = ctx.getCounters(from);
        const kinds = Object.keys(had);
        for (let i = 0; i < kinds.length; i++) {
            const kind = kinds[i]!;
            const n = had[kind]!;
            if (n <= 0) continue;
            const removed = ctx.removeCounter(from, kind, n);
            if (removed > 0) ctx.addCounter(onto, kind, removed);
        }
    },
    // CR 717.2a (issue #3234) — "this Class's level becomes N". A thin
    // declarative skin over `SpellContext.setLevel`, ONE execution path
    // (ADR 0045). Skipped when the target is gone (CR 608.2b —
    // `resolveObjectRef` returns undefined); the primitive itself refuses a
    // level that is not strictly greater than the current one, so a "becomes
    // level N" trigger can never be re-armed.
    setLevel(ctx, op) {
        const target = resolveObjectRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target) return;
        ctx.setLevel(target, op.level);
    },
    // CR 701.37a (issue #3217) — "Monstrosity N". A thin declarative skin
    // over `SpellContext.monstrosity`, ONE execution path (ADR 0045). Skipped
    // when the target is gone (CR 608.2b — `resolveObjectRef` returns
    // undefined); the primitive itself does nothing on an already-monstrous
    // permanent, so the counters and the event come once per object.
    monstrosity(ctx, op) {
        const target = resolveObjectRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target) return;
        const count = resolveValue(ctx, op.count);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (count === undefined) return;
        ctx.monstrosity(target, count);
    },
    // CR 702.171a — "This permanent becomes saddled until end of turn." A thin
    // declarative skin over `SpellContext.becomeSaddled`, ONE execution path
    // (ADR 0045). Skipped when the target is gone (CR 609.3); re-saddling a
    // saddled permanent is a no-op in the primitive.
    becomeSaddled(ctx, op) {
        const target = resolveObjectRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target) return;
        ctx.becomeSaddled(target);
    },
    // CR 720.3a — "this Case becomes solved." A thin declarative skin over
    // `SpellContext.becomeSolved`, ONE execution path (ADR 0045). Skipped when
    // the target is gone (CR 609.3).
    becomeSolved(ctx, op) {
        const target = resolveObjectRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target) return;
        ctx.becomeSolved(target);
    },
    // CR 723.3a (issue #3689) — "<this permanent> becomes prepared". A thin
    // adapter over `SpellContext.becomePrepared`, the seam "enters prepared"
    // uses: CR 723.3a's refusals (no prepare spell, already prepared) are a
    // silent no-op there, and the CR 723.3c exiled copy is made in the same
    // act. Skipped when the permanent is gone (CR 608.2b).
    becomePrepared(ctx, op) {
        const target = resolveObjectRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target) return;
        ctx.becomePrepared(target);
    },
    // CR 701.26 (issue #842) — tap or untap a permanent. A thin declarative
    // skin over `tap` / `untap`, ONE execution path (ADR 0045). Skipped when
    // the target is gone (CR 608.2b — the permanent left the battlefield;
    // `resolveObjectRef` returns undefined). The primitives themselves no-op
    // when the permanent is already in the requested state (CR 701.26a/b).
    // CR 613.1f (issue #2125) — a permanent loses ONE keyword (layer 6). A
    // thin declarative skin over `removeStaticAbilities` scoped to exactly
    // `op.ability`, ONE execution path (ADR 0045). An omitted `duration` is
    // INDEFINITE (CR 611.2a): the primitive records the removal with no
    // expiry, so only the leave-play purge (CR 400.7) clears it. Skipped when
    // the target is gone (CR 608.2b).
    loseAbility(ctx, op) {
        const target = resolveObjectRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target) return;
        const ability = op.ability;
        // CR 702.11e — losing hexproof loses every "hexproof from [quality]".
        ctx.removeStaticAbilities(
            target,
            (keyword) => keywordDenotes(keyword, ability),
            op.duration
        );
    },
    // CR 611.2a / 613.1f (issue #843) — grant a keyword static ability to a
    // permanent for a limited duration (layer 6). A thin declarative skin over
    // `grantStaticAbility`, ONE execution path (ADR 0045). Skipped when the
    // target is gone (CR 608.2b — the permanent left the battlefield;
    // `resolveObjectRef` returns undefined). The primitive appends the keyword
    // to the target's `staticAbilities` so combat / rules checks see it at read
    // time; the phase-boundary purge splices it back out on expiry.
    grantAbility(ctx, op) {
        const target =
            resolveObjectRef(ctx, op.target) ??
            sourceSpellGrantTarget(ctx, op) ??
            boundExileCardGrantTarget(ctx, op);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target) return;
        // Keyword static grant (Berserk's trample) OR a duration-scoped
        // activated-ability grant whose template lives on the resolving
        // source's `grantTemplates[]` (issue #738, Touch of Vitae). One field
        // is set per Op (enforced by `validate`); a card may emit both as two
        // separate `grantAbility` Ops (Touch of Vitae grants haste + the {0}
        // untap ability).
        if (op.ability) {
            // CR 611.2a (issue #1746) — an omitted `duration` is an INDEFINITE
            // grant ("… and has flying and first strike", Figure of Destiny):
            // route to the permanent-grant primitive, which records the grant
            // with no duration so the phase-boundary purge never ticks it out.
            if (op.duration === undefined) {
                ctx.grantStaticAbilityPermanent(target, op.ability);
            } else {
                ctx.grantStaticAbility(target, op.ability, op.duration);
            }
        }
        if (op.grantedActivatedId) {
            // CR 611.2c (issue #1880) — an omitted `duration` is an INDEFINITE
            // activated-ability grant (Urza's Saga chapters I / II): the effect
            // is generated by a resolving ability, so it does not depend on its
            // source remaining on the battlefield and never expires on its own.
            // Mirrors the keyword and triggered legs' duration split; both
            // primitives exist.
            if (op.duration === undefined) {
                ctx.grantActivatedAbilityPermanent(
                    target,
                    ctx.sourceCardId,
                    op.grantedActivatedId
                );
            } else {
                ctx.grantActivatedAbility(
                    target,
                    ctx.sourceCardId,
                    op.grantedActivatedId,
                    op.duration
                );
            }
        }
        if (op.grantedTriggeredId) {
            // CR 113.1 / 611.2a (issue #1665) — a TRIGGERED-ability grant whose
            // template lives on the resolving source's
            // `triggeredGrantTemplates[]` (Guardian Scalelord's Backup 1
            // handing the target creature the attack trigger printed below the
            // Backup line, CR 702.165c). Mirrors the keyword leg's
            // duration/indefinite split (CR 611.2a): both primitives exist.
            // CR 611.2c (issue #3379) — a `capture` freezes what the granted
            // template reads NOW; an unresolvable one grants nothing.
            const payload =
                op.capture !== undefined
                    ? resolveGrantCapture(ctx, op.capture)
                    : undefined;
            // no-op (CR 608.2b): the ability would name no one.
            if (payload === null) return;
            if (op.duration === undefined) {
                ctx.grantTriggeredAbilityPermanent(
                    target,
                    ctx.sourceCardId,
                    op.grantedTriggeredId,
                    payload
                );
            } else {
                ctx.grantTriggeredAbility(
                    target,
                    ctx.sourceCardId,
                    op.grantedTriggeredId,
                    op.duration,
                    payload
                );
            }
        }
        if (op.attackRequirement) {
            // CR 508.1d / 613.1f (issue #1972) — "This creature attacks each
            // combat if able", granted per-instance. One primitive covers both
            // durations: an omitted `duration` is indefinite (CR 611.2a). A
            // `defender` pins it to one player (issue #3247), resolved NOW so
            // the grant names a concrete id; an unresolvable ref grants
            // nothing (CR 608.2b — the requirement would name no one).
            if (op.defender === undefined) {
                ctx.grantAttackRequirement(target, op.duration);
            } else {
                const defenderId = resolvePlayerRef(ctx, op.defender);
                // no-op (CR 101.3): nothing it names resolves, so it is ignored.
                if (defenderId === undefined) return;
                ctx.grantAttackRequirement(target, op.duration, defenderId);
            }
        }
    },
    // CR 613.1d layer 4 (issue #1194) — add a subtype to a permanent
    // INDEFINITELY, in addition to its other types. A thin declarative skin
    // over `addSubtype`, ONE execution path (ADR 0045). Skipped when the
    // target is gone (CR 608.2b — `resolveObjectRef` returns undefined). No
    // duration — the resolving-ability effect doesn't depend on its source
    // staying in play (CR 611.2c), unlike the aura-style `subtype-add`
    // continuous static effect. An optional `duration` makes it a timed add.
    addSubtype(ctx, op) {
        const target = resolveObjectRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target) return;
        // CR 303.4 — "it becomes an Aura with enchant creature": the enchant
        // clause is granted together with the subtype. `host` is resolved to a
        // concrete instance id HERE, at grant time, so what gets stored on the
        // instance is plain JSON (the CR 303.4 "specific object" form names an
        // object, and that object is whatever the ref pointed at now). A
        // `host` ref that resolves to nothing (the named permanent already
        // left, CR 608.2b) yields no `hostId` clause rather than a restriction
        // nothing can satisfy.
        const spec = op.enchantRestriction;
        if (!spec) {
            ctx.addSubtype(
                target,
                op.subtype,
                undefined,
                op.duration,
                op.whileCounter
            );
            return;
        }
        const host = spec.host ? resolveObjectRef(ctx, spec.host) : undefined;
        ctx.addSubtype(target, op.subtype, {
            ...(spec.types ? { types: spec.types } : {}),
            ...(spec.players ? { players: true } : {}),
            ...(host && host.type === "permanent" ? { hostId: host.id } : {}),
        });
    },
    // CR 613.1e layer 5 (issue #1083) — set a target's color(s), replacing all
    // other derivation. A thin declarative skin over `setColorOverride`, ONE
    // execution path (ADR 0045). Skipped when the referenced object is gone
    // (CR 608.2b — `resolveObjectRef` returns undefined); the primitive itself
    // ignores `duration` for a non-permanent (spell) target.
    setColor(ctx, op) {
        const target = resolveObjectRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target) return;
        ctx.setColorOverride(target, op.colors, op.duration);
    },
    // CR 612.1 / 613.1c layer 3 (issue #2763) — a one-shot text change. A thin
    // declarative skin over `addTextChange`, ONE execution path (ADR 0045).
    // The resolving controller picks the REPLACED word among those the
    // target's text uses (CR 612.2), then its replacement from the same
    // family; each pick suspends until answered, and a lone candidate needs
    // no prompt. Skipped when the object is gone (CR 608.2b) or its text uses
    // no word of the named families. Naming a word the text does not use is
    // legal but changes nothing, so it is never offered: that pick and "no
    // change" are the same outcome.
    addTextChange(ctx, op) {
        const target = resolveObjectRef(ctx, op.target);
        if (!target) return; // CR 608.2b — the object is gone
        const candidates: TextChange[] = [];
        for (let i = 0; i < op.kinds.length; i++) {
            const kind = op.kinds[i];
            const present =
                kind === "color-word"
                    ? ctx.getColorWordsPresent(target)
                    : ctx.getLandTypesPresent(target);
            for (let j = 0; j < present.length; j++)
                candidates.push({ kind, from: present[j], to: present[j] });
        }
        if (candidates.length === 0) return;
        const candidateId = (c: TextChange): string =>
            op.kinds.length > 1 ? `${c.kind}:${c.from}` : c.from;
        const fromId =
            candidates.length === 1
                ? candidateId(candidates[0])
                : ctx.requestOptionChoice({
                      playerId: ctx.controller,
                      choiceId: TEXT_CHANGE_FROM_CHOICE_ID,
                      prompt: "Replace which word?",
                      options: candidates.map((c) => ({
                          id: candidateId(c),
                          label: textChangeWordLabel(c.from),
                          ...textChangeWordColor(c),
                      })),
                  });
        if (fromId === undefined) return "suspend";
        const replaced = candidates.find((c) => candidateId(c) === fromId);
        if (!replaced) return;
        const family: readonly string[] =
            replaced.kind === "color-word" ? COLOR_WORDS : BASIC_LAND_SUBTYPES;
        const to = ctx.requestOptionChoice({
            playerId: ctx.controller,
            choiceId: TEXT_CHANGE_TO_CHOICE_ID,
            prompt: `Replace "${replaced.from}" with:`,
            options: family
                .filter((word) => word !== replaced.from)
                .map((word) => ({
                    id: word,
                    label: textChangeWordLabel(word),
                    ...textChangeWordColor({ ...replaced, from: word }),
                })),
        });
        if (to === undefined) return "suspend";
        if (!family.includes(to) || to === replaced.from) return;
        ctx.addTextChange(
            target,
            { kind: replaced.kind, from: replaced.from, to },
            op.duration
        );
    },
    // CR 305.7 layer 4 (issue #1083) — replace a target land's subtypes for a
    // limited duration. A thin declarative skin over `setSubtypesUntil`, ONE
    // execution path (ADR 0045). Skipped when the referenced permanent is
    // gone (CR 608.2b — `resolveObjectRef` returns undefined); the primitive
    // itself no-ops for a non-permanent target.
    setSubtype(ctx, op) {
        const target = resolveObjectRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target) return;
        // issue #3809 — a `{ ref }` list is a chosen type ("becomes THAT
        // type", Unnatural Selection), resolved exactly as a filter's dynamic
        // subtype is. An unresolved choice resolves EMPTY and the Op is
        // skipped (CR 101.3): "becomes no creature type" is not what any
        // printed "becomes that type" means.
        // A declared creature family keeps only real creature types (CR
        // 205.3m): a ref naming the wrong binding family (a `choice` of
        // instance ids) must never write an id into the subtype line.
        const resolved = resolveFilterSubtypes(ctx, op.subtypes) ?? [];
        // A declared land family keeps only CR 205.3i's land types the same
        // way; it needs no ledger family, because a set on a permanent that
        // is a Land when layer 4 applies already replaces only its land types
        // (CR 305.7, `applyLandTypeReplacement`) — on a non-land the replace
        // is wholesale, as for any family-less set.
        const subtypes =
            op.family === "creature"
                ? resolved.filter((s) => CREATURE_SUBTYPES.has(s))
                : op.family === "land"
                  ? resolved.filter((s) => LAND_SUBTYPES.has(s))
                  : resolved;
        // no-op (CR 609.3): nothing left to act on; it does what it can.
        if (!Array.isArray(op.subtypes) && subtypes.length === 0) return;
        // CR 611.2a (issue #1746) — an omitted `duration` REPLACES the subtypes
        // INDEFINITELY ("this creature becomes a Kithkin Spirit", Figure of
        // Destiny): the pre-existing `setSubtypes` primitive (Living Lands'
        // resolve() closures) is exactly that effect, so no new primitive.
        if (op.whileSourceRemains) {
            // CR 611.2b — "for as long as this creature remains on the
            // battlefield" (Tide Shaper): tracked by the resolving permanent.
            ctx.setSubtypesWhileSourceRemains(
                target,
                subtypes,
                op.family === "creature" ? "creature" : undefined
            );
        } else if (op.duration === undefined) {
            ctx.setSubtypes(target, subtypes);
        } else {
            ctx.setSubtypesUntil(
                target,
                subtypes,
                op.duration,
                op.family === "creature" ? "creature" : undefined
            );
        }
    },
    // CR 208.2 / 611.1 (issue #1317) — turn a permanent into a creature with
    // the given base P/T, optional subtype/additionalTypes/grantedAbilities,
    // for `duration` or INDEFINITELY when `duration` is omitted (CR 611.2a —
    // Earthbend N). A thin declarative skin over `animateAsCreature`, ONE
    // execution path (ADR 0045). Skipped when the target is gone (CR 608.2b).
    animate(ctx, op) {
        const target = resolveObjectRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target) return;
        // CR 608.2h (issue #10555) — a value read off the game ("each equal
        // to its mana value") is determined once, here, when the effect is
        // applied; the primitive stores the locked numbers. A declared stat
        // that cannot be answered (CR 608.2b — its object is gone) skips the
        // Op rather than animate with half a base P/T.
        const power =
            op.power === undefined ? undefined : resolveValue(ctx, op.power);
        const toughness =
            op.toughness === undefined
                ? undefined
                : resolveValue(ctx, op.toughness);
        if (
            (op.power !== undefined && power === undefined) ||
            (op.toughness !== undefined && toughness === undefined)
        ) {
            // no-op (CR 101.3): nothing it names resolves, so it is ignored.
            return;
        }
        ctx.animateAsCreature(target, {
            power,
            toughness,
            subtype: op.subtype,
            subtypes: op.subtypes,
            // CR 205.3m (issue #10511) — "with all creature types".
            allCreatureTypes: op.allCreatureTypes,
            additionalTypes: op.additionalTypes,
            grantedAbilities: op.grantedAbilities,
            // CR 113.1 / 611.2a (issue #7203) — the quoted static ability,
            // located on the RESOLVING source's `staticGrantTemplates[]`.
            grantedStatic: op.grantedStaticId
                ? {
                      sourceCardId: ctx.sourceCardId,
                      templateId: op.grantedStaticId,
                  }
                : undefined,
            // Layer 5 (CR 613.1e / 105.3) — "becomes a 3/2 blue and black
            // Elemental creature". Handed to the primitive, which routes it
            // through the SAME `setColorOverride` machinery the `setColor` Op
            // skins so the colour reverts with the animation.
            colors: op.colors,
            duration: op.duration,
        });
    },
    // CR 613.4b layer 7b (issue #1318) — SET a permanent's base power and/or
    // toughness to a fixed value for `duration`. A thin declarative skin over
    // `SpellContext.setBasePT`, one execution path (ADR 0045). An omitted
    // `power`/`toughness` passes `undefined` straight through — the primitive
    // leaves that stat untouched (Island of Wak-Wak's power-only set). Skipped
    // when the referenced permanent is gone (CR 608.2b).
    setBasePT(ctx, op) {
        const target = resolveObjectRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target) return;
        // CR 611.2a (issue #1746) — an omitted `duration` is the primitive's
        // pre-existing `"indefinite"` sentinel (Wall of Tombstones), now
        // reachable from the DSL.
        ctx.setBasePT(
            target,
            op.power,
            op.toughness,
            op.duration ?? "indefinite"
        );
    },
    // CR 205.1a layer 4 (issue #2361) — SET a permanent's card types,
    // REPLACING every type it currently has, indefinitely (CR 611.2c). A thin
    // declarative skin over `setCardTypes`, ONE execution path (ADR 0045).
    // Skipped when the referenced permanent is gone (CR 608.2b —
    // `resolveObjectRef` returns undefined); the primitive itself no-ops for a
    // non-permanent target.
    setCardTypes(ctx, op) {
        const target = resolveObjectRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target) return;
        ctx.setCardTypes(target, op.types, op.duration);
    },
    // CR 205.1b / 613.1d layer 4 (issue #3725) — ADD a card type, keeping
    // the target's own, for `duration` or indefinitely (CR 611.2a). A thin
    // declarative skin over `addCardType`, ONE execution path (ADR 0045).
    // Skipped when the referenced permanent is gone (CR 608.2b).
    addCardType(ctx, op) {
        const target = resolveObjectRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target) return;
        ctx.addCardType(target, op.cardType, op.duration);
    },
    // CR 613.1f layer 6 (issue #2361) — the target permanent LOSES ALL
    // ABILITIES, indefinitely (CR 611.2c — Oko, Thief of Crowns' `+1`) or for
    // a stated `duration` (CR 611.2a). A thin
    // declarative skin over `loseAllAbilities`, ONE execution path (ADR 0045):
    // the same applier the continuous `ability-loss` static effect (Titania's
    // Song) writes through, so keyword, activated, triggered and intrinsic
    // mana abilities all stop functioning by one mechanism. Skipped when the
    // referenced permanent is gone (CR 608.2b).
    loseAllAbilities(ctx, op) {
        const target = resolveObjectRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target) return;
        ctx.loseAllAbilities(target, op.duration);
    },
    // CR 613.1f layer 6 / CR 611.2b (issue #1562) — the target permanent
    // LOSES ALL ABILITIES for as long as the CURRENTLY-RESOLVING permanent
    // remains on the battlefield (Tishana's Tidebinder's counter-then-rider).
    // `target` is an ANNOUNCED SLOT read via `resolveTargetRef` — NOT
    // `resolveObjectRef` — because the counter+rider template targets an
    // activated/triggered ABILITY on the stack, not a permanent directly, a
    // shape `resolveObjectRef`'s battlefield-only check would reject
    // outright. The permanent's real battlefield id is `target.stackSourceId`
    // (`TargetSelection.stackSourceId`, issue #1562 fixup) — captured at
    // target-selection time as `triggerSourceId ?? id`, NOT `target.id`
    // itself: CR 113.7a's countered-ability stack item borrows its SOURCE
    // PERMANENT's own battlefield id ONLY for an ACTIVATED ability
    // (`buildActivatedAbilityStackItem` clones the source); a TRIGGERED
    // ability's stack item carries a FRESH id with the real permanent in
    // `triggerSourceId` (`gre/triggers.ts` `buildTriggerItem`), and by the
    // time this Op runs the preceding `counter` Op has already spliced the
    // item off `state.stack` — nothing later could recover `triggerSourceId`
    // from the stack itself. Reading `target.id` here silently no-ops for
    // EVERY countered triggered ability. Optional `filter` gates the strip on
    // the target's LIVE battlefield characteristics, read through the SAME
    // battlefield-guaranteed matcher `objectMatchesFilter` uses. Skipped when
    // the slot is missing (CR 608.2b) or `filter` doesn't match.
    loseAllAbilitiesWhileSourceRemains(ctx, op) {
        const target = resolveTargetRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target) return;
        const sourceId = target.stackSourceId ?? target.id;
        if (op.filter) {
            const base = toPermanentFilter(ctx, op.filter);
            // no-op (CR 101.3): nothing it names resolves, so it is ignored.
            if (base === UNMATCHABLE_FILTER) return;
            const filter = { ...(base ?? {}), instanceIds: [sourceId] };
            const onBattlefield = ctx.allPlayerIds.some(
                (pid) => ctx.getBattlefieldIds(pid, filter).length > 0
            );
            // no-op (CR 608.2b): the object is gone or no longer legal.
            if (!onBattlefield) return;
        }
        ctx.loseAllAbilitiesWhileSourceRemains(sourceId);
    },
    // CR 701.24 (issue #844) — shuffle a player's library. A thin declarative
    // skin over `shuffleLibrary`, ONE execution path (ADR 0045): the seeded
    // PRNG reorder that also clears persistent knowledge (ADR 0026). Skipped
    // when the referenced player is gone (CR 608.2b — `resolvePlayerRef`
    // returns undefined).
    //
    // `action: "look"` (CR 701.20e, issue #11071) — the owner LOOKS at the top
    // `count` cards, privately: `peekLibraryTop` names the window, `markKnown`
    // grants the owner alone the knowledge (ADR 0026 — a look, not a reveal),
    // the transient look dialog shows it, and `bind` records the window as a
    // picks binding so a LATER Op of this script (a `choose-library-card`
    // pick, a `library-bottom-random` move) can consume it after whatever
    // decision the look informed. Never suspends; on a resumed pass the
    // cursor skips this Op, so neither the dialog nor the binding
    // is rewritten. A non-positive count or an empty library binds nothing.
    libraryLook(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (playerId === undefined) return;
        if (op.action === "look") {
            const n = resolveValue(ctx, op.count) ?? 0;
            // no-op (CR 107.1b): no positive amount to act with.
            if (n <= 0) return; // nothing to look at
            const ids = ctx.peekLibraryTop(playerId, n);
            if (ids.length === 0) return; // CR 609.3 — empty library
            ctx.markKnown(playerId, ids, playerId);
            ctx.notifyReveal([playerId], ids, ctx.sourceCardId, "look");
            if (op.bind) ctx.noteChoice(op.bind, ids);
            return;
        }
        // `action: "shuffle"` (issue #844; peek-and-reorder is the
        // `scryReorder` Op below, issue #885).
        ctx.shuffleLibrary(playerId);
    },
    // CR 608.2 / 701.24 (issue #898) — the resolving spell shuffles ITSELF
    // into its owner's library instead of the graveyard ("Shuffle ~ into its
    // owner's library", Green Sun's Zenith). A thin declarative skin over the
    // single SpellContext primitive `shuffleSelfIntoLibrary`, ONE execution
    // path (ADR 0045). No parameters to resolve — the primitive flags the
    // CURRENTLY-RESOLVING stack item (mirrors `exileSelf`'s design), so
    // `finalizeSpellResolution` reads the flag once resolution completes.
    shuffleSelfIntoLibrary(ctx) {
        ctx.shuffleSelfIntoLibrary();
    },
    // CR 608.2n — the resolving spell returns ITSELF to its owner's hand
    // instead of being put into its graveyard ("Return View from Above to its
    // owner's hand"). The hand sibling of `shuffleSelfIntoLibrary`: the
    // primitive flags the CURRENTLY-RESOLVING stack item and
    // `finalizeSpellResolution` reads the flag once resolution completes.
    returnSelfToHand(ctx) {
        ctx.returnSelfToHand();
    },
    // CR 401.4 look / CR 701.22 Scry / 701.25 Surveil / order-only (issue
    // #885) — look at / reorder the top of a library. A thin declarative skin
    // over the single SpellContext primitive `orderTop`, ONE execution path
    // (ADR 0045). SUSPENDS like `choice`/`mayPay`: `orderTop` returns `false`
    // while the `order-top` PendingChoice is pending (the Op then reports
    // "suspend" so the engine leaves the item on the stack, checkpointed at
    // this Op's position), and `true` once the chooser's ordering has been
    // applied (the un-kept cards to `destination`, the kept cards back on top).
    // Skipped when the player is gone or `count` ≤ 0 (CR 608.2b); `orderTop`
    // itself no-ops on an empty library.
    scryReorder(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        if (playerId === undefined) return; // CR 608.2b — player gone, skip
        const count = resolveValue(ctx, op.count);
        // no-op (CR 107.1b): no positive amount to act with.
        if (count === undefined || count <= 0) return;
        // Fateseal (issue #1532) — when `chooser` names a player other than the
        // library owner, the CONTROLLER decides top/bottom while looking at the
        // TARGET player's library (Jace, the Mind Sculptor +2). Skip the whole
        // effect if the chooser is gone (CR 608.2b). Undefined = owner chooses.
        const chooserId =
            op.chooser === undefined
                ? undefined
                : resolvePlayerRef(ctx, op.chooser);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (op.chooser !== undefined && chooserId === undefined) return;
        // `bindAll` names the choice after the binding (unique in its scope),
        // so the un-kept list can be read back once `orderTop` applied it; an
        // unbound Op keeps `orderTop`'s default id.
        const choiceId =
            op.bindAll === undefined ? undefined : `surveil-${op.bindAll}`;
        const applied = ctx.orderTop(playerId, count, {
            destination: op.destination,
            prompt: op.prompt,
            chooserId,
            ...(choiceId === undefined ? {} : { choiceId }),
        });
        if (!applied) return "suspend"; // enqueued the order-top choice — wait
        if (op.bindAll === undefined || choiceId === undefined) return;
        // CR 701.25a + CR 400.7j — "put into your graveyard this way": the
        // un-kept cards that are in the graveyard now. A card a CR 614
        // replacement exiled or shuffled back never arrived there. Left
        // uncaptured when none did (CR 609.3 — every reader skips).
        const inGraveyard = new Set(
            ctx.getGraveyardCards(playerId).map((c) => c.id)
        );
        const surveiled = ctx
            .readOrderedSecond(choiceId)
            .filter((id) => inGraveyard.has(id));
        if (surveiled.length > 0) ctx.noteChoice(op.bindAll, surveiled);
    },
    // CR 701.17 — mill: move the top `count` cards of a player's
    // library into their graveyard. A thin declarative skin over the single
    // `millCards` SpellContext primitive, ONE execution path
    // (ADR 0045): `millCards` re-reads the LIVE top id each pass so successive
    // mills chase the receding library top, stops early once it empties (CR
    // 701.17a), AND emits a CARD_MILLED event per card so "when this card is put
    // into your graveyard from your library" self-triggers fire (Gaea's
    // Blessing) — the mill analogue of `drawCards`. Deterministic — no choice,
    // no suspension. Skipped when the player is gone or `count` ≤ 0 (CR 608.2b).
    // CR 701.13 / 406.3 — exile the top N of a library, FACE UP.
    // The impulse first leg (The Legend of Roku I). Composition only: the same
    // `peekLibraryTop` window + per-card `moveCardById(…, "library", "exile")`
    // pair `lookDistribute`'s `destination: "exile"` leg runs, plus the
    // CR 607 `linkExileToSource` stamp `hideaway` uses. No new primitive.
    exileTopOfLibrary(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        if (playerId === undefined) return; // CR 608.2b — player gone, skip
        // "Exile the top card" with no numeral is the common shape.
        const count = op.count === undefined ? 1 : resolveValue(ctx, op.count);
        // no-op (CR 107.1b): no positive amount to act with.
        if (count === undefined || count <= 0) return;
        // A short library exiles what is there; an empty one exiles nothing
        // and the whole Op is a clean no-op (CR 608.2b).
        const topIds = ctx.peekLibraryTop(playerId, count);
        // no-op (CR 609.3): nothing left to act on; it does what it can.
        if (topIds.length === 0) return;
        // CR 603.3b / 608.2i — ONE instruction, ONE exile occurrence: the
        // batched primitive emits a single `CARDS_EXILED` carrying all three
        // cards, where a per-card `moveCardById` loop would emit three and
        // give Laelia, the Blade Reforged three counters for one exile.
        // CR 406.3 (issue #7295) — `faceDown`: "look at the top N … exile them
        // face down", known to the player alone (they looked). Rides the same
        // batch, so it is still ONE exile occurrence.
        // `knownTo` names a looker other than the library's owner ("Target
        // opponent exiles … face down. You may look at …"); an unresolvable
        // one falls back to the owner, so the cards are never left face up.
        // `"nobody"` grants no look: the cards are face down to everyone.
        const knowerId =
            op.knownTo === "nobody"
                ? null
                : ((op.knownTo === undefined
                      ? undefined
                      : resolvePlayerRef(ctx, op.knownTo)) ?? playerId);
        const exiled = ctx.moveCardsById(
            playerId,
            topIds,
            "library",
            "exile",
            op.faceDown ? knowerId : undefined
        );
        for (let j = 0; j < exiled.length; j++) {
            const id = exiled[j];
            // CR 607 / 406.6 — stamp the resolving source so a later Op (here
            // or in a linked second ability) can name exactly these cards
            // through `{ exiledWithSource: true }`.
            if (op.linkToSource) {
                ctx.linkExileToSource(id, ctx.sourceInstanceId);
            }
        }
        // The same set as a picks binding for a consumer in THIS script —
        // `mill`'s `bindAll` shape (issue #2600), written with the plain
        // `noteChoice` a `choice` Op's picks use. Left uncaptured when nothing
        // moved, so a reader finds nothing rather than falling back to a zone.
        if (op.bindAll && exiled.length > 0) {
            ctx.noteChoice(op.bindAll, exiled);
        }
    },
    mill(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        if (playerId === undefined) return; // CR 608.2b — player gone, skip
        const count = resolveValue(ctx, op.count);
        // no-op (CR 107.1b): no positive amount to act with.
        if (count === undefined || count <= 0) return;
        const milledIds = millPasses(ctx, playerId, count, op.repeatWhile);
        // issue #1095 — snapshot the FIRST genuinely-milled card (CR 608.2h)
        // so "if a land card was milled this way" (Loafing Giant) can read its
        // last-known types off the binding. Mirrors `discardAtRandom`'s bind
        // exactly, down to the graveyard-card snapshot kind. Uncaptured when
        // nothing landed in a graveyard — an empty library, or every card
        // redirected to exile by a CR 614 replacement (that card was exiled,
        // not milled, so it must NOT satisfy the gate). CR 608.2b.
        if (op.bind && milledIds.length > 0) {
            bindSnapshot(ctx, op.bind, {
                type: "graveyard-card",
                id: milledIds[0],
                playerId,
            });
        }
        // issue #2600 — the same set, WHOLE, as a picks binding: the ids that
        // genuinely reached the graveyard, in mill order. Written with the
        // plain `noteChoice` a `choice` Op's picks use rather than through
        // `bindSnapshot` (which stores one object's characteristics, not a
        // set), so every existing picks consumer reads it unchanged. Left
        // uncaptured when nothing was milled, exactly like `bind` above —
        // CR 608.2b, and an uncaptured candidate source makes the pick that
        // reads it find nothing rather than fall back to the whole zone.
        if (op.bindAll && milledIds.length > 0) {
            ctx.noteChoice(op.bindAll, milledIds);
        }
    },
    // CR 701.20a + CR 400.7 — reveal the top `count` card(s) of a library and
    // route each one by WHAT IT IS: "Reveal the top card of your library. If
    // it's a land card, put it onto the battlefield. Otherwise, put it into
    // your hand." (Nadu, Winged Wisdom). A thin declarative skin over existing
    // primitives, ONE execution path (ADR 0045): `peekLibraryTop` names the
    // window, `markKnownToAll` + `notifyReveal` make it public (the same pair
    // `lookDistribute`'s reveal leg fires), and each card leaves the library through
    // `putFromLibraryOntoBattlefield` or `moveCardById` — the exact two
    // primitives `moveZone`'s `cards` shape already dispatches between.
    //
    // DETERMINISTIC — the destination is dictated by the revealed card's own
    // characteristics, so unlike `lookDistribute` / `scryReorder` /
    // `revealAndCategorize` there is nothing to pick and this Op never
    // suspends. Skipped when the player is gone, `count` ≤ 0, or the library
    // is empty (CR 608.2b — an empty library reveals nothing, and fires no
    // reveal dialog).
    revealTopAndRoute(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        if (playerId === undefined) return; // CR 608.2b — player gone, skip
        const count = op.count === undefined ? 1 : resolveValue(ctx, op.count);
        // no-op (CR 107.1b): no positive amount to act with.
        if (count === undefined || count <= 0) return;
        const topIds = ctx.peekLibraryTop(playerId, count);
        if (topIds.length === 0) return; // CR 608.2b — empty library
        // Snapshot the revealed cards' characteristics BEFORE any of them move:
        // routing card 1 onto the battlefield mutates the library, and a later
        // card's filter must still be read against what was revealed.
        const revealed = new Map(
            ctx
                .getLibraryCards(playerId)
                .filter((c) => topIds.includes(c.id))
                .map((c) => [c.id, c])
        );
        // CR 701.20a — the reveal is public and happens BEFORE the cards are
        // routed: `markKnownToAll` is the persistent grant (a card revealed on
        // its way to hand stays visible to the opponent), `notifyReveal` is the
        // transient dialog. Fired exactly once — this Op never suspends, so
        // there is no resumed pass that could double-pop it.
        ctx.markKnownToAll(playerId, topIds);
        ctx.notifyReveal(
            ctx.allPlayerIds.slice(),
            topIds,
            ctx.sourceCardId,
            "reveal"
        );
        for (let i = 0; i < topIds.length; i++) {
            const id = topIds[i];
            const card = revealed.get(id);
            if (card === undefined) continue; // CR 608.2b — no longer there
            // FIRST MATCH WINS across the ordered `routes`; no match falls
            // through to `fallback` (the Oracle text's "Otherwise, …").
            const route = op.routes.find((r) =>
                matchesCardFilter(ctx, card, r.filter)
            );
            const destination = route?.to ?? op.fallback;
            // No otherwise-clause: the card stays on top, revealed (CR 701.20b).
            if (destination === "stay") continue;
            if (destination === "battlefield") {
                // CR 614.12 — the revealed cards enter at once.
                ctx.putFromLibraryOntoBattlefield(playerId, id, {
                    enteringTogether: topIds,
                });
            } else {
                ctx.moveCardById(playerId, id, "library", destination);
            }
        }
    },
    // CR 701.20a + CR 400.7 (issue #2707) — "reveal cards from the top of
    // your library UNTIL you reveal a <filter> card" (Oath of Druids). The
    // "until" sibling of `revealTopAndRoute` directly above: same primitives,
    // same reveal pair, same two routing calls — only the WINDOW differs (a
    // stop condition instead of a fixed `count`). Deterministic, never
    // suspends, so the reveal dialog fires exactly once.
    revealUntilMatch(ctx, op) {
        // CR 614.12a / ADR 0100 D5 — REPLAY SAFETY. An `attacking` match parks
        // on the CR 508.4 `attack-target` choice and the resume re-executes
        // this Op: without the done-marker it would reveal again from the new
        // top and put a SECOND card onto the battlefield. Written after the
        // routing, holding the match ids so the replay re-binds them.
        const doneKey = `#revealUntilMatch:${ctx.getScriptCheckpoint() ?? 0}`;
        const done = ctx.recallChoice(doneKey);
        if (done !== undefined) {
            if (op.bind !== undefined && done.length > 0) {
                ctx.noteChoice(op.bind, done.slice());
            }
            return;
        }
        const playerId = resolvePlayerRef(ctx, op.player);
        // CR 101.3 — an instruction impossible to perform is ignored.
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (playerId === undefined) return; // no such player: nothing to do
        // Characteristics of every library card, read BEFORE anything moves —
        // routing the match onto the battlefield mutates the library, and the
        // remaining cards must still be read against what was revealed.
        const byId = new Map(
            ctx.getLibraryCards(playerId).map((c) => [c.id, c])
        );
        // ONE `peekLibraryTop` call for the whole library: it is the only
        // primitive that returns library ids in TOP-DOWN order, which is what
        // "until" means. `getLibraryCards` is order-agnostic and supplies only
        // the size and the characteristics.
        const ordered = ctx.peekLibraryTop(playerId, byId.size);
        if (ordered.length === 0) return; // CR 101.3 — empty library, no-op
        // Walk top-down and stop AT the `matchCount`-th match (inclusive —
        // the matching card is itself revealed, CR 701.20a). "Until you
        // reveal two land cards" (issue #10561) is `matchCount: 2`. With
        // `matchTotalManaValue` the matches' mana values are totalled instead
        // (CR 202.3) and the walk stops at the match that reaches the total.
        const wanted = op.matchCount ?? 1;
        const wantedTotal = op.matchTotalManaValue;
        let total = 0;
        const revealed: string[] = [];
        const matchIds: string[] = [];
        for (let i = 0; i < ordered.length; i++) {
            const id = ordered[i];
            const card = byId.get(id);
            if (card === undefined) continue; // CR 101.3 — no longer there
            revealed.push(id);
            if (matchesCardFilter(ctx, card, op.filter)) {
                matchIds.push(id);
                total += card.manaValue;
                const reached =
                    wantedTotal === undefined
                        ? matchIds.length >= wanted
                        : total >= wantedTotal;
                if (reached) break;
            }
        }
        // CR 701.20a — the whole revealed prefix is public BEFORE any of it is
        // routed. `markKnownToAll` is the persistent grant, `notifyReveal` the
        // transient dialog: the same pair `revealTopAndRoute` and `explore`
        // fire.
        ctx.markKnownToAll(playerId, revealed);
        ctx.notifyReveal(
            ctx.allPlayerIds.slice(),
            revealed,
            ctx.sourceCardId,
            "reveal"
        );
        // Fewer matches than wanted (none at all included): the whole library
        // was revealed and every non-match goes to `rest`. The `match` leg is
        // carried out for the matches that exist and ignored past them — its
        // "that card" has no further referent (CR 101.3) — while the `rest`
        // clause is performable and is carried out as far as possible (CR
        // 609.3). Deliberately NOT cited as 608.2b, which is target legality
        // on resolution and says nothing about impossible instructions. This
        // is why Oath's clause is a "may": revealing with no creature card
        // left mills the library.
        // ORDERING, and it is a correctness property rather than an accident:
        // the whole `rest` prefix is routed BEFORE any match. A `match:
        // "battlefield"` card therefore enters with the milled cards already
        // in the graveyard, which is what an ETB trigger reading them (a
        // graveyard count, a delirium check) has to see.
        const matchSet = new Set(matchIds);
        const restIds = revealed.filter((id) => !matchSet.has(id));
        if (op.rest === "libraryBottomRandom") {
            // CR 401.4 (issue #10561) — "the rest on the bottom of your
            // library in a random order": an in-place seeded reorder that
            // also ends the reveal (the knowledge clear).
            ctx.putCardsOnBottomInRandomOrder(playerId, restIds, "library");
        } else if (op.rest !== "shuffleIntoLibrary") {
            // The shuffle-back rest stays where it is: the shuffle below
            // moves it.
            routeRevealedFromLibrary(ctx, playerId, restIds, op.rest);
        }
        // CR 110.5b / CR 508.4 — the authored entry: "tapped", "attacking".
        const entry: AuthoredEntryState = {
            ...(op.tapped === true ? { entersTapped: true } : {}),
            ...(op.attacking === true ? { entersAttacking: true } : {}),
        };
        routeRevealedFromLibrary(
            ctx,
            playerId,
            matchIds,
            op.match,
            Object.keys(entry).length > 0 ? entry : undefined
        );
        // CR 701.24a — "shuffle all other cards revealed this way into your
        // library": ONE shuffle, after the match has left, also on a walk
        // that found no match (the whole library was revealed, CR 609.3).
        // CR 701.20d — the reordered cards stop being revealed, which
        // `shuffleLibrary` enforces by clearing every library card's
        // knowledge.
        if (op.rest === "shuffleIntoLibrary") ctx.shuffleLibrary(playerId);
        // Issue #2608 — "that card", named for a later Op by its id (a picks
        // binding). No match → no referent, the binding stays uncaptured and
        // every reader skips (CR 609.3).
        if (op.bind !== undefined && matchIds.length > 0) {
            ctx.noteChoice(op.bind, matchIds);
        }
        ctx.noteChoice(doneKey, matchIds.slice());
    },
    // CR 701.44 (issue #2376) — the Explore keyword action. A thin declarative
    // skin composed of primitives that already exist, ONE execution path (ADR
    // 0045): `peekLibraryTop` + `getLibraryCards` name and read the revealed
    // card, `markKnownToAll` + `notifyReveal` make it public (the SAME pair
    // `revealTopAndRoute` above uses), `moveCardById` sends a land to hand,
    // `addCounter` puts the +1/+1 counter on the exploring permanent, and the
    // "may put the revealed card into their graveyard" tail is `orderTop` at
    // `n: 1, destination: "graveyard"` — the Surveil 1 drag picker (CR 701.25),
    // which is exactly what that clause is. No new SpellContext primitive.
    //
    // SUSPENDS on the nonland branch, so this executor runs TWICE (CR 608.3 —
    // the interpreter checkpoints at this Op and re-enters HERE, not at
    // position 0). Everything that must happen EXACTLY ONCE — the reveal
    // dialog and the +1/+1 counter — is fenced behind a `noteChoice` latch
    // keyed by this Op's own checkpoint index, so two `explore` Ops in one
    // script never share it (`recallChoice` scans every step for the id).
    // The counter is placed BEFORE the graveyard-or-top choice is raised, the
    // order CR 701.44a states.
    explore(ctx, op) {
        const target = resolveObjectRef(ctx, op.target);
        if (!target) return; // CR 608.2b — the exploring permanent is gone
        // CR 701.44a — the library, the hand and the graveyard are all THAT
        // PERMANENT's controller's, never the ability's controller's.
        const controllerId = ctx.getController(target);
        // `pos` is `runOpList`'s pre-order cursor position, committed by
        // `setScriptCheckpoint` immediately before dispatch, so it is THIS
        // Op's own position. It is what makes the latch unique per Op
        // INSTANCE: two `explore` Ops in one script never share a latch, and
        // `recallChoice`'s `key.endsWith(":" + id)` scan is anchored on the
        // colon, so `pos: 1` cannot collide with `pos: 11`. (`explore` inside
        // a `forEach` body is rejected outright by the validator — CR 701.44c/d
        // — so the iteration-scoping `scopedContext` applies to `$`-prefixed
        // ids is not relied on here.)
        const pos = ctx.getScriptCheckpoint() ?? 0;
        const latchId = `explore-done-${pos}`;
        const orderChoiceId = `explore-top-${pos}`;
        const resumed = ctx.recallChoice(latchId) !== undefined;
        const topIds = ctx.peekLibraryTop(controllerId, 1);
        // CR 608.2b — an empty library reveals nothing; the permanent has still
        // explored (CR 701.44b), which is unobservable without an explore
        // trigger in the pool.
        // no-op (CR 609.3): nothing left to act on; it does what it can.
        if (topIds.length === 0) return;
        const revealedId = topIds[0];
        const card = ctx
            .getLibraryCards(controllerId)
            .find((c) => c.id === revealedId);
        if (card === undefined) return; // CR 608.2b — no longer there
        if (!resumed) {
            // CR 701.44a — the reveal is public and happens BEFORE the branch:
            // `markKnownToAll` is the persistent grant (a card revealed on its
            // way to hand stays visible to the opponent), `notifyReveal` the
            // transient dialog.
            ctx.markKnownToAll(controllerId, [revealedId]);
            ctx.notifyReveal(
                ctx.allPlayerIds.slice(),
                [revealedId],
                ctx.sourceCardId,
                "reveal"
            );
        }
        // CR 701.44a — "If a land card is revealed this way, that player puts
        // that card into their hand." No counter, no choice, no suspension.
        // Matched through the shared `matchesCardFilter`, like every other
        // hidden-zone read in this module.
        if (matchesCardFilter(ctx, card, { type: "Land" })) {
            ctx.moveCardById(controllerId, revealedId, "library", "hand");
            return;
        }
        // CR 701.44a — "Otherwise, that player puts a +1/+1 counter on the
        // exploring permanent and may put the revealed card into their
        // graveyard." The counter first, then the choice.
        if (!resumed) {
            ctx.addCounter(target, "+1/+1", 1);
            ctx.noteChoice(latchId, ["1"]);
        }
        const applied = ctx.orderTop(controllerId, 1, {
            destination: "graveyard",
            prompt: "Explore — keep the revealed card on top of your library, or put it into your graveyard.",
            choiceId: orderChoiceId,
        });
        if (!applied) return "suspend"; // enqueued the order-top choice — wait
    },
    // CR 401.4 (issue #984, extended #1101, renamed + `keepTo` #2070) — look
    // at the top `look` cards, put `take` (default 1) to `keepTo` (HAND or
    // the LIBRARY TOP — Thassa's Oracle), the rest to `destination` (the
    // library BOTTOM by default, or the GRAVEYARD — Reviving Vapors). A thin
    // declarative skin composed of existing primitives (the Stock Up
    // composition generalized), ONE execution path (ADR 0045). SUSPENDS like
    // `choice` / `scryReorder`: a single `look-distribute` `requestChoice`
    // over exactly the looked-at ids (candidateIds — projected face-up as
    // `libraryPeek`, never the whole hidden library) drives the unified
    // KEEP/second pick; the first execution enqueues it and reports
    // "suspend", the resumed execution reads the two ordered lists back and
    // finishes the moves. The kept cards move to `keepTo`
    // (`moveCardById`→hand, or `putLibraryCardsOnTop`→library top); the
    // un-kept looked-at cards go to `destination` via `bottomLookedAtCards`
    // (bottomed + marked known, ADR 0026, for the library-bottom default;
    // moved straight to the graveyard, no `markKnown`, for the graveyard leg
    // — issue #1101). The count is EXACTLY `keep` ({min,max}=keep unless
    // `optional`), so the two lists always partition the looked-at set.
    // Skipped when the player is gone, `look` ≤ 0, or the library is empty
    // (CR 608.2b — never suspends then). `op.reveal` (CR 701.20a) turns the
    // private look into a PUBLIC reveal — see the two guarded sites below
    // ("window" vs "kept").
    lookDistribute(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        if (playerId === undefined) return; // CR 608.2b — player gone, skip
        // Chooser≠zone-owner seam (issue #1570, Karn's +1 "an opponent chooses
        // one of them") — the CHOOSER picks from `playerId`'s library, mirroring
        // `scryReorder`'s `chooser` (issue #1532). Default = the library owner
        // (every card shipped before #1570). Unresolvable chooser skips (CR 608.2b).
        const chooserId =
            op.chooser === undefined
                ? playerId
                : resolvePlayerRef(ctx, op.chooser);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (chooserId === undefined) return;
        const look = resolveValue(ctx, op.look);
        // no-op (CR 107.1b): no positive amount to act with.
        if (look === undefined || look <= 0) return;
        const topIds = ctx.peekLibraryTop(playerId, look);
        // no-op (CR 609.3): nothing left to act on; it does what it can.
        if (topIds.length === 0) return; // empty library — no look, no suspend
        const take = op.take === undefined ? 1 : resolveValue(ctx, op.take);
        // no-op (CR 107.1b): no positive amount to act with.
        if (take === undefined || take <= 0) return;
        const optional = op.optional === true;
        const randomBottom = op.randomBottom === true;
        const destination = op.destination ?? "library-bottom";
        // Keep-eligible subset: with a `filter` (Narset's "noncreature, nonland
        // card") only the looked-at cards matching it may be kept; the rest
        // (incl. filtered-out cards) always go to `destination` (issue #1266).
        // The whole looked-at window is still SHOWN face-up ("look at the top
        // four") — only the KEEP pile is gated, via the `eligibleIds`
        // allow-list, so `candidateIds` stays the full window and the peek
        // reveals all of it.
        let eligible: string[] | undefined;
        if (op.filter) {
            const filter = op.filter;
            const byId = new Map(
                ctx.getLibraryCards(playerId).map((c) => [c.id, c])
            );
            eligible = topIds.filter((id) => {
                const c = byId.get(id);
                return c !== undefined && matchesCardFilter(ctx, c, filter);
            });
        }
        const keep = Math.min(take, (eligible ?? topIds).length);
        // Nothing takeable (filter matched nothing, or take clamped to 0): no
        // real choice — skip straight to sending the looked-at cards to
        // `destination`. Auto-resolve over a zero-branch pick rather than
        // prompt an empty picker (the Arena UX default for choice-less
        // resolutions). No `bind` either — nothing was kept (CR 608.2b).
        if (keep === 0 && op.otherwise === undefined) {
            notifyNothingKept(ctx, chooserId, topIds, op.reveal);
            bottomLookedAtCards(
                ctx,
                playerId,
                topIds,
                new Set(),
                randomBottom,
                [],
                destination,
                op.counters
            );
            return;
        }
        // With an `otherwise` fallback a keep-nothing first pick (no eligible
        // card, here) skips straight to the fallback choice below instead of
        // prompting an empty picker.
        const firstPicks =
            keep === 0
                ? []
                : ctx.requestChoice({
                      playerId: chooserId,
                      // A fixed choiceId is unique per Op position: the
                      // pipeline keys on `step:choiceId` and `step` IS this
                      // Op's checkpointed position, so two lookDistribute Ops
                      // at different positions never collide.
                      choiceId: "dig-to-hand",
                      kind: "look-distribute",
                      zone: "library",
                      // The chooser picks from `playerId`'s library (Karn's
                      // "an opponent chooses one of them") — `zoneOwnerId`
                      // names the library owner when it differs from the
                      // chooser, the same seam `scryReorder`'s fateseal uses.
                      ...(chooserId !== playerId
                          ? { zoneOwnerId: playerId }
                          : {}),
                      // The FULL looked-at window is shown (candidateIds);
                      // `eligibleIds` (when a filter is present) restricts
                      // which of those may be kept — the filtered-out cards
                      // can only go to `destination`.
                      candidateIds: topIds,
                      eligibleIds: eligible,
                      // `optional` ("you may") allows keeping 0; otherwise
                      // EXACTLY `keep`. The picker partitions the rest to the
                      // second zone (submit validates the partition) unless
                      // `randomBottom` discards the order.
                      count: { min: optional ? 0 : keep, max: keep },
                      destination,
                      // `keepTo` (issue #2070) — where the keep-pile itself
                      // lands, so the frontend picker labels the pile
                      // ("Hand" vs "Top of library") without guessing from
                      // `destination` (the UN-kept cards' target).
                      keepTo: op.keepTo,
                      // Narset's random bottom: nothing for the picker to
                      // order — the client mounts the simple grid pick.
                      randomizeRest: randomBottom ? true : undefined,
                      prompt:
                          op.prompt ??
                          keepPromptFor(op.keepTo, destination, randomBottom),
                  });
        if (firstPicks === undefined) return "suspend"; // enqueued — wait
        // Public reveal (CR 701.20a), fired ONCE here on the resumed pass (the
        // pre-`requestChoice` code re-runs on resume, so anything above would
        // double-pop the dialog). Two scopes:
        //   - "window" ("Reveal the top N ..."): the whole looked-at window is
        //     shown in the reveal dialog — the opponent sees every revealed
        //     card (Reviving Vapors, Torsten).
        //   - "kept" ("Look at the top N ... you may reveal a card you keep"):
        //     only the cards actually taken are shown (War-blue / Narset).
        // Either way only the KEPT cards get the PERSISTENT known-to-all grant
        // (they ride into hand and must stay visible — the "eye" + opponent
        // view); the un-kept cards keep their destination's own visibility
        // (public graveyard, or hidden random bottom), so a revealed card put
        // back on a random bottom is NOT leaked by a stale knownTo stamp.
        // (`reveal` never rides with `otherwise` — validator-enforced.)
        if (op.reveal !== undefined && firstPicks.length > 0) {
            ctx.markKnownToAll(playerId, firstPicks);
        }
        if (op.reveal !== undefined) {
            ctx.notifyReveal(
                ctx.allPlayerIds.slice(),
                op.reveal === "window" ? topIds : firstPicks,
                ctx.sourceCardId,
                "reveal"
            );
        }
        let picks = firstPicks;
        let keptTo = op.keepTo;
        let orderChoiceId = "dig-to-hand";
        // CR 608.2c — "If you don't, put a card from among them into your
        // hand": the first keep took nothing, so a second choice over the SAME
        // window (nothing has left the library yet) puts EXACTLY `take` of any
        // looked-at cards to `otherwise.keepTo`. Its answer is stored under its
        // own choiceId, so the resumed pass re-reads the first (empty) answer
        // and lands here again.
        if (firstPicks.length === 0 && op.otherwise !== undefined) {
            const fallbackKeep = Math.min(take, topIds.length);
            const fallbackPicks = ctx.requestChoice({
                playerId: chooserId,
                choiceId: "dig-otherwise",
                kind: "look-distribute",
                zone: "library",
                ...(chooserId !== playerId ? { zoneOwnerId: playerId } : {}),
                candidateIds: topIds,
                count: { min: fallbackKeep, max: fallbackKeep },
                destination,
                keepTo: op.otherwise.keepTo,
                randomizeRest: randomBottom ? true : undefined,
                prompt:
                    op.otherwise.prompt ??
                    keepPromptFor(
                        op.otherwise.keepTo,
                        destination,
                        randomBottom
                    ),
            });
            if (fallbackPicks === undefined) return "suspend";
            picks = fallbackPicks;
            keptTo = op.otherwise.keepTo;
            orderChoiceId = "dig-otherwise";
        }
        // The kept cards go to their keep zone (issue #2070); `tapped` (CR
        // 110.5b) is the first keep's battlefield entry only.
        placeLookDistributeKeep(
            ctx,
            playerId,
            keptTo,
            picks,
            picks === firstPicks && op.tapped === true
        );
        // `bind` (issue #1101) — snapshot the FIRST kept card so a later Op
        // (e.g. `gainLife`'s `manaValue: { of: { ref: op.bind } }`, Reviving
        // Vapors) can read it back through the ordinary object-ref path.
        // SCOPE (issue #2070): only exercised with `keepTo: "hand"` today —
        // the card is ALREADY in hand at this point, and `bindSnapshot`'s
        // non-permanent branch reads `target.playerId` for controller/owner
        // and `ctx.getManaValue` for the mana-value slot, both of which work
        // for a `"hand-card"` target (unlike destroy/exile's PRE-move
        // snapshot, there's no last-known-info need here: the object still
        // physically sits in the hand array `resolveObjectRef`'s fallback
        // re-reads). No shipped `keepTo: "library-top"` card binds yet.
        if (op.bind && op.keepTo === "hand" && picks.length > 0) {
            bindSnapshot(ctx, op.bind, {
                type: "hand-card",
                id: picks[0],
                playerId,
            });
        }
        const pickSet = new Set(picks);
        // The un-kept looked-at cards (every looked-at id not taken, incl. the
        // filtered-out ones) go to `destination`.
        const chosenBottom = randomBottom
            ? []
            : ctx.readOrderedSecond(orderChoiceId);
        bottomLookedAtCards(
            ctx,
            playerId,
            topIds,
            pickSet,
            randomBottom,
            chosenBottom,
            destination,
            op.counters
        );
    },
    // CR 702.75a (issue #783) — HIDEAWAY: look at the top `look` cards, exile
    // ONE face down (visible to its controller alone, CR 406.3), and bottom the
    // rest in a random order (CR 401.4). Structurally `lookDistribute` with the kept
    // card routed to face-down, source-LINKED exile instead of to hand, and it
    // reuses lookDistribute's whole tail verbatim: the same `look-distribute`
    // `requestChoice` and the same `bottomLookedAtCards` split. The link
    // (`linkExileToSource`, CR 607) is what a LATER "you may play the exiled
    // card" ability on the same permanent reads back — `grantCastFromExile`'s
    // `{ exiledWithSource: true }` selector. Skipped (never suspends) when the
    // player is gone, `look` <= 0, or the library is empty (CR 608.2b).
    hideaway(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        if (playerId === undefined) return; // CR 608.2b — player gone, skip
        const look = resolveValue(ctx, op.look);
        // no-op (CR 107.1b): no positive amount to act with.
        if (look === undefined || look <= 0) return;
        const topIds = ctx.peekLibraryTop(playerId, look);
        // no-op (CR 609.3): nothing left to act on; it does what it can.
        if (topIds.length === 0) return; // empty library — no look, no suspend
        const picks = ctx.requestChoice({
            playerId,
            // A fixed choiceId is unique per Op position: the pipeline keys on
            // `step:choiceId` and `step` IS this Op's checkpointed position.
            choiceId: "hideaway",
            kind: "look-distribute",
            zone: "library",
            candidateIds: topIds,
            // CR 702.75a exiles EXACTLY one of the looked-at cards — not a
            // "may", and never more than one.
            count: { min: 1, max: 1 },
            destination: "library-bottom",
            // "put the rest on the bottom ... in a RANDOM order" — no ordering
            // pick for the client to mount, and no knowledge granted below.
            randomizeRest: true,
            prompt:
                op.prompt ??
                "Choose a card to exile face down; the rest go on the bottom of your library in a random order.",
        });
        if (picks === undefined) return "suspend"; // enqueued — wait
        const chosen = picks[0];
        if (chosen !== undefined) {
            // CR 702.75a / 406.3 — exiled FACE DOWN, and the permanent's
            // controller (and only they) may look at it for as long as it stays
            // in exile. `exileFaceDown` grants `knownTo: [controller]`, which is
            // exactly the per-viewer gate `projectExileCard` re-derives on the
            // wire: the controller's projection carries the real identity, every
            // other viewer's carries the face-down sentinel.
            // CR 702.75a hideaway exiles the card FACE DOWN outright, so it
            // is face down to its controller too — they may LOOK (issue #2904).
            ctx.exileFaceDown(
                playerId,
                chosen,
                "library",
                playerId,
                "face-down-exile"
            );
            // CR 607 / 702.75a — link the exiled card to THIS permanent so the
            // later "play the exiled card" ability can only ever reach the card
            // this ability exiled.
            ctx.linkExileToSource(chosen, ctx.sourceInstanceId);
        }
        // The un-exiled looked-at cards go to the true bottom, unordered and
        // unknown (`randomBottom` = true). The exiled card is already out of the
        // library, so it can never be re-bottomed here.
        bottomLookedAtCards(
            ctx,
            playerId,
            topIds,
            new Set(picks),
            true,
            [],
            "library-bottom"
        );
    },
    // CR 701.54 — the Ring tempts a player (`gre/ring.ts`): the emblem first
    // (CR 701.54c), then the Ring-bearer pick — a pick that waits, among
    // several creatures, forced for one, none for none — then the temptation
    // completes, which counts even when there was no creature (CR 701.54d).
    // The re-run after a suspension finds the emblem already got.
    ringTempts(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        if (playerId === undefined) return; // CR 608.2b — player gone, skip
        ctx.getTheRing(playerId);
        const candidates = ctx.ringBearerCandidates(playerId);
        let chosen: string | undefined = candidates[0];
        if (candidates.length > 1) {
            const picks = ctx.requestChoice({
                playerId,
                // Unique per Op position: the pipeline keys on `step:choiceId`.
                choiceId: "ring-bearer",
                kind: "choose-permanents",
                zone: "battlefield",
                candidateIds: candidates,
                count: 1,
                prompt:
                    op.prompt ??
                    "The Ring tempts you: choose a creature you control as your Ring-bearer.",
            });
            if (picks === undefined) return "suspend"; // enqueued — wait
            chosen = picks[0];
        }
        ctx.completeRingTemptation(playerId, chosen);
    },
    // CR 701.62a (issue #2072) — MANIFEST DREAD: look at the top two cards,
    // manifest one of them (CR 701.40a — face down onto the battlefield as a
    // 2/2, through the canonical entry chokepoint), THEN put the other into the
    // graveyard. The `hideaway` arrangement with the kept card routed to a
    // face-down battlefield entry instead of face-down exile, and the shared
    // `bottomLookedAtCards` tail pointed at the graveyard. CR 608.2b — a gone
    // player or an empty library is a no-op, and a lone card is a forced
    // manifest with no prompt (nothing to choose between, nothing binned).
    manifestDread(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        if (playerId === undefined) return; // CR 608.2b — player gone, skip
        const topIds = ctx.peekLibraryTop(playerId, 2);
        // no-op (CR 609.3): nothing left to act on; it does what it can.
        if (topIds.length === 0) return; // empty library — no look, no suspend
        let chosen: string | undefined = topIds[0];
        if (topIds.length > 1) {
            const picks = ctx.requestChoice({
                playerId,
                // A fixed choiceId is unique per Op position: the pipeline keys
                // on `step:choiceId` and `step` IS this Op's checkpointed
                // position.
                choiceId: "manifest-dread",
                kind: "look-distribute",
                zone: "library",
                candidateIds: topIds,
                // CR 701.62a — "Manifest ONE of them": exactly one, not a may.
                count: { min: 1, max: 1 },
                destination: "graveyard",
                prompt:
                    op.prompt ??
                    "Choose a card to manifest; the other goes into your graveyard.",
            });
            if (picks === undefined) return "suspend"; // enqueued — wait
            chosen = picks[0];
        }
        // no-op (CR 609.3): nothing left to act on; it does what it can.
        if (chosen === undefined) return;
        // CR 701.40a / 708.3 — turned face down BEFORE it enters, stamped as
        // manifested so its controller may later turn it up for its mana cost
        // (CR 701.40b, `gre/morph.ts`).
        ctx.putFromLibraryOntoBattlefield(playerId, chosen, {
            faceDown: "manifest",
        });
        // CR 701.62a — "then put the cards you looked at that were not
        // manifested this way into your graveyard". The manifested card has
        // already left the library, so it is never binned here.
        bottomLookedAtCards(
            ctx,
            playerId,
            topIds,
            new Set([chosen]),
            true,
            [],
            "graveyard"
        );
    },
    // CR 701.58a (issue #11962) — CLOAK the top card of a library: turned face
    // down BEFORE it enters (CR 708.3) and put onto the battlefield as the
    // 2/2 ward {2} body, through the canonical entry chokepoint, which turns a
    // card that does not enter back up where it went (CR 701.58f). CR 608.2b —
    // a gone player or an empty library is a no-op, and the binding is left
    // undeclared when nothing entered, so a follow-up Op skips.
    cloak(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        if (playerId === undefined) return; // CR 608.2b — player gone, skip
        const top = ctx.peekLibraryTop(playerId, 1)[0];
        // no-op (CR 609.3): nothing left to act on; it does what it can.
        if (top === undefined) return;
        const entered = ctx.putFromLibraryOntoBattlefield(playerId, top, {
            faceDown: "cloak",
        });
        if (entered && op.bind)
            bindSnapshot(ctx, op.bind, { type: "permanent", id: top });
    },
    // CR 701.20a + CR 401.4 (issue #1364) — reveal a fixed top-N window ONCE,
    // keep AT MOST ONE card per category out of that single shared window, and
    // send everything unkept to `destination`. Atraxa, Grand Unifier.
    //
    // Structurally `lookDistribute` with a categorized keep instead of a single
    // filter+take, and it reuses lookDistribute's whole tail verbatim (the same
    // `look-distribute` choice, the same `bottomLookedAtCards` split, the same
    // reveal/markKnownToAll protocol) — only the ELIGIBILITY and the COUNT
    // CEILING differ. The categories are resolved against the revealed window
    // here (each `EffectCardFilter` → the matching revealed ids) and carried on
    // the choice, so the client renders them and gates clicks through the same
    // `categorizedPick` matching the submit path validates with. `count.max` is
    // the maximum matching, NOT the category count: with ten revealed lands and
    // eight categories only ONE card can be kept, and offering eight would be a
    // pick that cannot be made (CR 608.2b).
    revealAndCategorize(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        if (playerId === undefined) return; // CR 608.2b — player gone, skip
        const look = resolveValue(ctx, op.look);
        // no-op (CR 107.1b): no positive amount to act with.
        if (look === undefined || look <= 0) return;
        const topIds = ctx.peekLibraryTop(playerId, look);
        // no-op (CR 609.3): nothing left to act on; it does what it can.
        if (topIds.length === 0) return; // empty library — no look, no suspend
        const randomBottom = op.randomBottom === true;
        const destination = op.destination ?? "library-bottom";
        // Resolve each category against the revealed window. A revealed card
        // matching no category is never hand-eligible — it can only be sent to
        // `destination` (the same role `lookDistribute`'s filtered-out cards play).
        const byId = new Map(
            ctx.getLibraryCards(playerId).map((c) => [c.id, c])
        );
        const categories = op.categories.map((category) => ({
            label: category.label,
            cardIds: topIds.filter((id) => {
                const card = byId.get(id);
                return (
                    card !== undefined &&
                    matchesCardFilter(ctx, card, category.filter)
                );
            }),
        }));
        const eligible = categorizedEligibleIds(categories);
        const keep = maxCategorizedPicks(categories);
        // Nothing keepable (no revealed card matched any category): no real
        // choice — skip straight to the bottom/graveyard split rather than
        // prompting an empty picker (the Arena auto-resolve default).
        if (keep === 0) {
            notifyNothingKept(ctx, playerId, topIds, op.reveal);
            bottomLookedAtCards(
                ctx,
                playerId,
                topIds,
                new Set(),
                randomBottom,
                [],
                destination
            );
            return;
        }
        const picks = ctx.requestChoice({
            playerId,
            // Fixed choiceId, unique per Op position (the pipeline keys on
            // `step:choiceId` and `step` IS this Op's checkpointed position).
            choiceId: "reveal-categorize",
            kind: "look-distribute",
            zone: "library",
            candidateIds: topIds,
            eligibleIds: eligible,
            categories,
            // "You MAY put a card of that type" (Atraxa) — min 0. A mandatory
            // categorize keeps as many as the matching allows.
            count: { min: op.optional === true ? 0 : keep, max: keep },
            destination,
            randomizeRest: randomBottom ? true : undefined,
            prompt:
                op.prompt ??
                "Put up to one card of each category into your hand.",
        });
        if (picks === undefined) return "suspend"; // enqueued — wait
        // CR 701.20a, fired ONCE here on the resumed pass (everything above
        // re-runs on resume, so a reveal placed there would double-pop). Only
        // the KEPT cards get the persistent known-to-all grant — an unkept card
        // heading to a random bottom must not stay leaked by a stale stamp.
        if (op.reveal !== undefined && picks.length > 0) {
            ctx.markKnownToAll(playerId, picks);
        }
        if (op.reveal !== undefined) {
            ctx.notifyReveal(
                ctx.allPlayerIds.slice(),
                op.reveal === "window" ? topIds : picks,
                ctx.sourceCardId,
                "reveal"
            );
        }
        for (let i = 0; i < picks.length; i++) {
            const id = picks[i];
            ctx.moveCardById(playerId, id, "library", op.keepTo ?? "hand");
        }
        // "the cards exiled this way" — a PICKS binding of the kept ids, only
        // when something was kept (an uncaptured binding reads as empty).
        if (op.bind !== undefined && picks.length > 0) {
            ctx.noteChoice(op.bind, picks.slice());
        }
        const chosenBottom = randomBottom
            ? []
            : ctx.readOrderedSecond("reveal-categorize");
        bottomLookedAtCards(
            ctx,
            playerId,
            topIds,
            new Set(picks),
            randomBottom,
            chosenBottom,
            destination
        );
    },
    // CR 608.2d / 701.9 / 701.21a — per-category choice from an already-
    // visible set; the full design note sits on `execChooseCategorized`.
    chooseCategorized(ctx, op) {
        return execChooseCategorized(ctx, op, categorizedPhaseOf(op));
    },
    // CR 401.4 (issue #1046) — put N hand cards on top of the library, in the
    // player's chosen order. A thin declarative skin over the single
    // SpellContext primitive `moveHandCardToLibraryTop`, ONE execution path
    // (ADR 0045). SUSPENDS like `choice` / `scryReorder` / `lookDistribute`: the
    // first execution raises a `choose-hand-card` PendingChoice over the
    // resolved player's whole hand and reports "suspend" — `runOpList`
    // checkpoints THIS Op's own pre-order position BEFORE calling it, so an
    // earlier Op in the same script (e.g. `draw`) is skipped on resume (CR
    // 608.3, the bug the old Brainstorm `resolveSteps` split fixed by hand).
    // The resumed execution reads the ordered picks back and moves each to
    // the top via `moveHandCardToLibraryTop`, which unshifts — so the LAST
    // picked card ends up literally on top, meaning the player's pick order
    // IS the resulting top-of-library order (CR 401 "in any order"). Skipped
    // when the player is gone, `count` ≤ 0, or the hand is empty (CR
    // 608.2b — never suspends then); `count` clamps to hand size.
    putBack(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        if (playerId === undefined) return; // CR 608.2b — player gone, skip
        const count = resolveValue(ctx, op.count);
        // no-op (CR 107.1b): no positive amount to act with.
        if (count === undefined || count <= 0) return;
        const handSize = ctx.getHandIds(playerId).length;
        const clamped = Math.min(count, handSize);
        // no-op (CR 609.3): nothing left to act on; it does what it can.
        if (clamped <= 0) return; // empty hand — nothing to put back
        const picks = ctx.requestChoice({
            playerId,
            // A fixed choiceId is unique per Op position: the pipeline keys
            // on `step:choiceId` and `step` IS this Op's checkpointed
            // position, mirroring `scryReorder`'s "order-top" / `lookDistribute`'s
            // "dig-to-hand" fixed ids.
            choiceId: "put-back",
            kind: "choose-hand-card",
            zone: "hand",
            count: clamped,
            // Client-routing hint (UI only): mount the ordered HAND→TOP drag
            // picker. The ordered picks ARE the resulting top order (last =
            // topmost), applied below via `moveHandCardToLibraryTop`.
            putOnTop: true,
            prompt:
                op.prompt ??
                `Choose ${clamped} card(s) to put on top of your library (last picked ends up on top).`,
        });
        if (picks === undefined) return "suspend"; // enqueued — wait
        // Resume — move each pick to the top; the LAST pick lands on top
        // last (unshift), so the player's chosen order IS the resulting
        // top-of-library order.
        // ADR 0026 — the owner keeps knowing each put-back card on top
        // (private — no reveal clause here); knowledge is granted inside the
        // primitive itself so every hand→library-top site shares it.
        for (let i = 0; i < picks.length; i++) {
            const id = picks[i];
            ctx.moveHandCardToLibraryTop(playerId, id);
        }
    },
    // CR 615 (issue #845) — establish a damage-prevention shield. A thin
    // declarative skin over three SpellContext prevention primitives, ONE
    // execution path per mode (ADR 0045). Each mode is skipped when its
    // referenced permanent / player is gone (CR 608.2b — the resolver returns
    // undefined); the `next-n` primitive additionally no-ops on amount ≤ 0.
    preventDamage(ctx, op) {
        if (op.mode === "all-combat") {
            // CR 615, Fog — prevent all combat damage for the rest of the turn
            // (global, cleared at CLEANUP; no target, no duration).
            ctx.preventAllCombatDamage();
            return;
        }
        if (op.mode === "combat-to-and-by") {
            // CR 615, Maze of Ith / Ebony Horse — per-instance two-way combat
            // prevention shield.
            const target = resolveObjectRef(ctx, op.target);
            // no-op (CR 608.2b): the object is gone or no longer legal.
            if (!target) return;
            ctx.preventAllCombatDamageToAndBy(target, op.duration);
            return;
        }
        if (op.mode === "all-from-source") {
            // CR 615 (issue #1955) — SOURCE-scoped, recipient-agnostic: all
            // damage (or all combat damage) the named source would deal this
            // turn is prevented, to anyone. Falling Timber / Guard Dogs
            // (`combatOnly: true`), Rith's Charm's third mode (all damage).
            // The shield is keyed on the source's INSTANCE id, which both a
            // battlefield permanent and a stack spell have (a spell is a legal
            // damage source — CR 609.7 — and `dealDamage` already uses the
            // stack item's own id as `sourceInstanceId`). Skipped when the
            // source is gone (CR 608.2b) or resolves to a PLAYER, whose id
            // would key a shield that never matches any damage source.
            const source = resolveObjectRef(ctx, op.source);
            // no-op (CR 608.2b): the object is gone or no longer legal.
            if (!source || source.type === "player") return;
            // CR 615.1a / 608.2 (issue #5410) — "dealt TO YOU": the recipient
            // player is resolved once, here; a gone player skips the shield.
            const recipientPlayerId =
                op.to === undefined
                    ? undefined
                    : resolvePlayerRef(ctx, op.to.player);
            // no-op (CR 101.3): nothing it names resolves, so it is ignored.
            if (op.to !== undefined && recipientPlayerId === undefined) return;
            ctx.preventAllDamageFromSources({
                sourceIds: [source.id],
                ...(op.combatOnly ? { combatOnly: true } : {}),
                ...(recipientPlayerId === undefined
                    ? {}
                    : { recipientPlayerId }),
            });
            return;
        }
        if (op.mode === "all-from-chosen-source") {
            // CR 609.7a / 615.1a — all damage (or all combat damage) the
            // CHOSEN source would deal this turn, to anyone. The id is read
            // RAW from the picks binding, as `"next-from-source"` does: the
            // chosen source may be a spell on the stack. An uncaptured
            // binding — no legal source to choose — creates no shield.
            const sourceIds = resolvePicks(ctx, op.source);
            // no-op (CR 609.3): nothing left to act on; it does what it can.
            if (!sourceIds || sourceIds.length === 0) return;
            // CR 615.1a / 608.2 — "dealt TO YOU": the recipient player is
            // resolved once, here; a gone player skips the shield.
            const recipientPlayerId =
                op.to === undefined
                    ? undefined
                    : resolvePlayerRef(ctx, op.to.player);
            // no-op (CR 101.3): nothing it names resolves, so it is ignored.
            if (op.to !== undefined && recipientPlayerId === undefined) return;
            // CR 603.7a / 603.7b — "whenever damage … is prevented this way
            // this turn": the delayed trigger is created WITH the shield, and
            // the shield reports each prevention to that trigger's id, so no
            // other shield's preventions reach it. Its colour words are read
            // through this ability's text changes (CR 612) once, as the
            // effect is created.
            const watch = op.whenPrevented;
            const preventionWatchId =
                watch === undefined
                    ? undefined
                    : ctx.scheduleDelayedTrigger(
                          ctx.sourceCardId,
                          INLINE_DELAYED_TRIGGER_ID,
                          "this-turn-damage-prevented-this-way",
                          {},
                          undefined,
                          {
                              oracleText: watch.oracleText,
                              effects: watch.effects,
                          },
                          undefined,
                          undefined,
                          watch.sourceColors?.map((c) =>
                              ctx.substituteColorWord(c)
                          )
                      );
            ctx.preventAllDamageFromSources({
                sourceIds,
                ...(op.combatOnly ? { combatOnly: true } : {}),
                ...(recipientPlayerId === undefined
                    ? {}
                    : { recipientPlayerId }),
                ...(preventionWatchId === undefined
                    ? {}
                    : { preventionWatchId }),
            });
            return;
        }
        if (op.mode === "all-from-matching") {
            // CR 615 / 615.6 (issue #1955) — FILTER-scoped: no target is
            // named, and the match is re-read at the moment damage would be
            // dealt, so a creature that becomes blue after this resolves is
            // covered too (Radiant Kavu).
            ctx.preventAllDamageFromSources({
                match: op.match,
                ...(op.combatOnly ? { combatOnly: true } : {}),
            });
            return;
        }
        if (op.mode === "all-to-matching") {
            // CR 615.1a / 615.6 (issue #3810) — the RECIPIENT-side mirror of
            // "all-from-matching": no recipient id is bound, and the filter is
            // re-read at the moment damage would be dealt, so a creature that
            // comes under the named player's control LATER in the turn is
            // shielded too (Divine Light). `controller` is resolved here,
            // once, because "you" is the resolving controller (CR 608.2);
            // only the MEMBERSHIP it selects stays live.
            const controllerId =
                op.match.controller === undefined
                    ? undefined
                    : resolvePlayerRef(ctx, op.match.controller);
            // no-op (CR 101.3): nothing it names resolves, so it is ignored.
            if (op.match.controller !== undefined && controllerId === undefined)
                return;
            ctx.preventAllDamageToMatching({
                match: {
                    ...(controllerId === undefined ? {} : { controllerId }),
                    ...(op.match.cardType === undefined
                        ? {}
                        : { cardType: op.match.cardType }),
                    ...(op.match.sourceColors === undefined
                        ? {}
                        : { sourceColors: op.match.sourceColors }),
                },
                ...(op.combatOnly ? { combatOnly: true } : {}),
            });
            return;
        }
        if (op.mode === "next-from-source") {
            // CR 609.7a / 615.1a (issue #5601) — "the next time <the chosen
            // source> would deal damage to <player> this turn, prevent that
            // damage": one shield per picked id, used up by the first damage
            // event from that source to that player. The id is read RAW from
            // the picks binding, never re-resolved through the battlefield:
            // the chosen source may be a spell on the stack, and the shield
            // is keyed on its instance id (`dealDamage` sources a spell's
            // damage from that same id). An uncaptured binding — no legal
            // source was there to choose — creates no shield.
            const sourceIds = resolvePicks(ctx, op.source);
            // no-op (CR 609.3): nothing left to act on; it does what it can.
            if (!sourceIds || sourceIds.length === 0) return;
            const playerId = resolvePlayerRef(ctx, op.to.player);
            // no-op (CR 101.3): nothing it names resolves, so it is ignored.
            if (playerId === undefined) return;
            // CR 609.7b — the qualifier the shield rechecks, its colour
            // words read through this ability's text changes (CR 612) once,
            // as the effect is created — the same reading the choice made.
            const match =
                op.match === undefined
                    ? undefined
                    : {
                          ...(op.match.colors === undefined
                              ? {}
                              : {
                                    colors: op.match.colors.map((c) =>
                                        ctx.substituteColorWord(c)
                                    ),
                                }),
                          ...(op.match.cardType === undefined
                              ? {}
                              : { cardType: op.match.cardType }),
                      };
            for (let i = 0; i < sourceIds.length; i++) {
                const sourceId = sourceIds[i];
                // CR 615.5 — `then` rides the shield: the rider is the
                // prevention effect's own additional effect, applied as the
                // shield is used, never a separate delayed trigger.
                ctx.preventNextDamageFromSource(
                    sourceId,
                    playerId,
                    op.duration,
                    match,
                    op.then
                );
            }
            return;
        }
        if (op.mode === "next-n-divided") {
            // CR 615.1 / 601.2d / 120.4 (issue #1955) — the DIVIDED sibling of
            // "next-n": one prevent-the-next-N shield per announced target,
            // sized by the split the caster assigned at ANNOUNCEMENT. The
            // split is read back through the same `resolveChosenDivision`
            // path `dealDamageDividedAsChosen` uses (stack item
            // `targetAmounts`, with the deterministic ≥1-each fallback when
            // no explicit split was recorded — which is what the bot's
            // amount-free `selectTargets` produces). Pollen Remedy.
            const total =
                op.total === "X"
                    ? ctx.getX()
                    : op.total === "X+1"
                      ? ctx.getX() + 1
                      : op.total;
            ctx.preventNextNDamageDividedAsChosen(
                // CR 608.2b (issue #2985) — see `dealDamageDividedAsChosen`.
                legalTargetSlots(ctx.targets),
                total,
                op.duration
            );
            return;
        }
        // "next-n" (CR 615.1) — a prevent-the-next-N shield on a permanent or a
        // relative player. `to` mirrors dealDamage's recipient union.
        const amount = resolveValue(ctx, op.amount);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (amount === undefined) return;
        if ("player" in op.to) {
            const playerId = resolvePlayerRef(ctx, op.to.player);
            // no-op (CR 101.3): nothing it names resolves, so it is ignored.
            if (playerId === undefined) return;
            ctx.preventNextNDamageToTarget(
                { type: "player", id: playerId },
                amount,
                op.duration
            );
            return;
        }
        const target = resolveObjectRef(ctx, op.to);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target) return;
        ctx.preventNextNDamageToTarget(target, amount, op.duration);
    },
    // CR 614.9 (issue #3810) — the recipient-keyed redirection shield: "the
    // next N damage that would be dealt to <from> this turn is dealt to <to>
    // instead". A thin declarative skin over the single SpellContext primitive
    // `redirectNextNDamage`, ONE execution path (ADR 0045). Both ends resolve
    // through the same recipient vocabulary `dealDamage.to` uses, so an
    // announced "any target" slot lands as a player or a permanent
    // indifferently. Skipped when either end is gone (CR 608.2b) or the amount
    // is non-positive; CR 614.9's "the effect does nothing" when the
    // DESTINATION has left by the time damage would be redirected is decided
    // on the damage path, not here, because that is when the rule asks.
    redirectDamage(ctx, op) {
        const amount = resolveValue(ctx, op.amount);
        // no-op (CR 107.1b): no positive amount to act with.
        if (amount === undefined || amount <= 0) return;
        const from = resolveRedirectEnd(ctx, op.from);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!from) return;
        const to = resolveRedirectEnd(ctx, op.to);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!to) return;
        ctx.redirectNextNDamage(from, to, amount, op.duration);
    },
    // CR 701.19 (issue #846) — stack a regeneration shield on a permanent. A
    // thin declarative skin over the single SpellContext primitive
    // `applyRegenerationShield`, ONE execution path (ADR 0045). Skipped when the
    // referenced permanent is gone (CR 608.2b — `resolveObjectRef` returns
    // undefined); the primitive itself also no-ops on a non-permanent selection
    // and off the battlefield.
    regenerate(ctx, op) {
        const target = resolveObjectRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target) return;
        ctx.applyRegenerationShield(target);
    },
    // CR 702.26b (issue #4573) — phase the permanent out until its controller's
    // next untap step. A thin skin over the single SpellContext primitive
    // `phaseOut`, ONE execution path (ADR 0045). Skipped when the referenced
    // permanent is gone (CR 608.2b); a non-permanent selection is a no-op.
    phaseOut(ctx, op) {
        const target = resolveObjectRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (target?.type !== "permanent") return;
        ctx.phaseOut(target.id, { returnOn: { kind: "untap-cycle" } });
    },
    // CR 701.19c (issue #1283) — the inverse of `regenerate`: flag the creature
    // so it can't be regenerated for the rest of the turn. `$source` resolves
    // to the source's own selection, so the single setTarget primitive covers
    // the self-lock (Clergy) too. No-op off the battlefield / on a non-creature
    // (CR 608.2b — the primitive checks both).
    preventRegeneration(ctx, op) {
        const target = resolveObjectRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target) return;
        ctx.setTargetCantBeRegeneratedThisTurn(target);
    },
    // CR 701.14a — two creatures fight. CR 701.14b: if EITHER side is gone or
    // an illegal target (its slot blanked by the CR 608.2b gate), neither
    // fights — the Op is skipped whole rather than half-applied. Thin skin
    // over the single `fight` primitive, one execution path (ADR 0045).
    fight(ctx, op) {
        const creature = resolveObjectRef(ctx, op.creature);
        const other = resolveObjectRef(ctx, op.other);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!creature || !other) return;
        ctx.fight(other, creature);
    },
    // CR 614.1a (issue #1095) — arm the one-shot "if it would die this turn,
    // exile it instead" replacement. Thin skin over the single primitive
    // `setExileOnDeath`, one execution path (ADR 0045). No-op when the target
    // is gone or is not a permanent (CR 608.2b — an "any target" spell aimed
    // at a player has no creature for "that creature" to name).
    exileOnDeath(ctx, op) {
        const target = resolveObjectRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target || target.type !== "permanent") return;
        ctx.setExileOnDeath(target, op.planeswalkers === true);
    },
    // CR 614.1a (issue #8165) — arm the persistent "if it would leave the
    // battlefield, exile it instead" replacement. Thin skin over the single
    // primitive `setExileOnLeave`. No-op when the target is gone or was never
    // put on the battlefield (CR 609.3 — a redirected reanimation).
    exileOnLeave(ctx, op) {
        const target = resolveObjectRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target || target.type !== "permanent") return;
        ctx.setExileOnLeave(target);
    },
    // CR 615.12 / 614.9 (issue #2231) — arm the turn-scoped "damage dealt to
    // that creature can't be prevented or dealt instead to another permanent or
    // player" lock. Thin skin over the single primitive
    // `setDamageLockThisTurn`, one execution path (ADR 0045). No-op when the
    // target is gone or is not a permanent (CR 608.2b).
    lockDamage(ctx, op) {
        const target = resolveObjectRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target || target.type !== "permanent") return;
        ctx.setDamageLockThisTurn(target);
    },
    // CR 615.12 (issue #3303) — arm the GAME-scoped "damage can't be prevented
    // this turn" lock (Stomp). Thin skin over the single primitive
    // `suppressDamagePreventionThisTurn`, one execution path (ADR 0045). No
    // target to resolve and no failure mode: the flag is on the game, so
    // nothing it depends on can have left the battlefield (CR 608.2b).
    suppressDamagePrevention(ctx) {
        ctx.suppressDamagePreventionThisTurn();
    },
    // CR 510.1c (issue #1283) — mark a permanent so it assigns no combat damage
    // this turn (source-side prevention). Thin skin over the single primitive
    // `markAssignsNoCombatDamage`, one execution path (ADR 0045). No-op when the
    // target is gone (CR 608.2b — `resolveObjectRef` returns undefined).
    markAssignsNoCombatDamage(ctx, op) {
        const target = resolveObjectRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target) return;
        ctx.markAssignsNoCombatDamage(target);
    },
    // CR 709.5f — unlock: the controller chooses a LOCKED half and the
    // permanent gains that half's unlocked designation.
    unlockHalf(ctx, op) {
        const target = resolveObjectRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target) return;
        const lock = ctx.getHalfLockState(target);
        // no-op (CR 609.3): not a permanent split card, or no locked half.
        if (!lock || lock.locked.length === 0) return;
        const side = chooseHalf(ctx, lock.locked, lock.names, "Unlock");
        if (side === "suspend") return "suspend";
        if (side === undefined) return;
        ctx.unlockHalf(target, side);
    },
    // CR 709.5g — lock: the controller chooses an UNLOCKED half and the
    // permanent loses that half's unlocked designation.
    lockHalf(ctx, op) {
        const target = resolveObjectRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target) return;
        const lock = ctx.getHalfLockState(target);
        // no-op (CR 609.3): not a permanent split card, or no unlocked half.
        if (!lock || lock.unlocked.length === 0) return;
        const side = chooseHalf(ctx, lock.unlocked, lock.names, "Lock");
        if (side === "suspend") return "suspend";
        if (side === undefined) return;
        ctx.lockHalf(target, side);
    },
    // CR 701.27 / 712 (issue #1210, ADR 0067) — transform a permanent. A thin
    // declarative skin over the single SpellContext primitive `transform`,
    // ONE execution path (ADR 0045). CR 712.6a — the SAME toggle flips
    // either direction (front → back / back → front), so a card never needs
    // two Ops. Skipped when the target is gone (CR 608.2b —
    // `resolveObjectRef` returns undefined); the primitive itself also
    // no-ops when the permanent's current face declares no `backFace`.
    transform(ctx, op) {
        const target = resolveObjectRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target) return;
        ctx.transform(target);
    },
    // CR 712 / 400.7 / 306.5b (issue #2380) — exile a permanent and return it
    // to the battlefield transformed, under its OWNER's control (the ORI
    // flip-walker template). A thin declarative skin over the single
    // SpellContext primitive `exileAndReturnTransformed`, ONE execution path
    // (ADR 0045). The SIBLING of `transform` above — that one flips a
    // permanent in place (same object, CR 712.6a), this one makes a NEW object
    // via two real zone changes (CR 400.7). Skipped when the target is gone
    // (CR 608.2b — `resolveObjectRef` returns undefined).
    exileAndReturnTransformed(ctx, op) {
        const target = resolveObjectRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target) return;
        // `controller` omitted (every caller before issue #2399) keeps the
        // primitive's OWNER default — the ORI flip-walker wording. An
        // unresolvable ref falls back to that same default rather than
        // skipping the flip: the exile leg of the Oracle clause is
        // unconditional (CR 608.2b applies to the missing TARGET, not to a
        // missing controller).
        const controllerId =
            op.controller === undefined
                ? undefined
                : resolvePlayerRef(ctx, op.controller);
        ctx.exileAndReturnTransformed(target, controllerId);
    },
    // CR 701.42a / 713.1a (issue #3341, ADR 0161) — "If you both own and control
    // <this> and <partner>, exile them, then meld them". The condition is read
    // on resolution: false, or no counterpart, exiles nothing. A token copy
    // passes it (a token has an owner), which is how CR 701.42c's exile-and-stay
    // case is reached, inside the primitive.
    //
    // CR 614.12a / ADR 0100 D5 — REPLAY SAFETY. An `entersAttacking` entry parks
    // on the CR 508.4 `attack-target` choice and the resume re-executes this Op.
    // The melded permanent then passes the gate above as the holder again, so
    // without the done-marker a second counterpart on the board would be melded
    // with it. Written after the primitive, never before: a replay of the
    // `meld-partner` pick has not melded yet.
    meld(ctx, op) {
        const doneKey = `#meld:${ctx.getScriptCheckpoint() ?? 0}`;
        if (ctx.recallChoice(doneKey) !== undefined) return;
        const holder = ctx.sourceInstanceId;
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (holder === undefined) return;
        const you = ctx.controller;
        if (
            ctx.getOwnerId(holder) !== you ||
            !ctx.getBattlefieldIds(you).includes(holder)
        ) {
            // no-op (CR 608.2c): a step the text makes conditional is not taken.
            return;
        }
        const filter = toPermanentFilter(ctx, op.partner);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (filter === UNMATCHABLE_FILTER) return;
        const eligible = ctx
            .getBattlefieldIds(you, filter)
            .filter((id) => id !== holder && ctx.getOwnerId(id) === you);
        // no-op (CR 609.3): nothing left to act on; it does what it can.
        if (eligible.length === 0) return;
        let partner = eligible[0];
        if (eligible.length > 1) {
            const picks = ctx.requestChoice({
                playerId: you,
                choiceId: "meld-partner",
                kind: "choose-permanents",
                zone: "battlefield",
                count: 1,
                prompt: "Choose the permanent to meld with.",
                candidateIds: eligible,
            });
            if (picks === undefined) return "suspend";
            // no-op (CR 609.3): nothing left to act on; it does what it can.
            if (picks[0] === undefined) return;
            partner = picks[0];
        }
        ctx.meldPermanents(holder, partner, {
            entersTapped: op.entersTapped,
            entersAttacking: op.entersAttacking,
        });
        ctx.noteChoice(doneKey, [holder]);
    },
    // CR 111 / 701.7 (issue #847) — create token permanents. A thin declarative
    // skin over the single SpellContext primitive `createToken`, ONE execution
    // path (ADR 0045): the JSON-pure `token` spec is passed verbatim, the tokens
    // enter under the resolved `controller`. Skipped when the controller cannot
    // be resolved (CR 608.2b — `resolvePlayerRef` returns undefined) or the
    // count is a `ref`/`count` whose binding was never captured; a non-positive
    // count creates nothing (CR 707.1 — "create N tokens" with N ≤ 0 is a
    // no-op). No `createdBy` provenance is stamped — provenance links
    // (Tetravus / Tawnos's Wand) are multi-Op choice-scoped cards that stay
    // resolve() this wave.
    createToken(ctx, op) {
        const controllerId = resolvePlayerRef(ctx, op.controller);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (controllerId === undefined) return;
        // CR 614.12a / ADR 0100 D5 — REPLAY SAFETY. A token whose entry parks on
        // an as-enters choice suspends the resolution; resume is a RE-ENTRY, not
        // a continuation, and `runOpList` re-executes the Op at exactly the
        // resume position. Without a done-marker this Op would create a SECOND
        // batch of tokens. The marker is written for the WHOLE batch right after
        // `ctx.createToken` returns — `createTokenPermanents` resolves `count`
        // once and creates every token of the batch in that one call, parking
        // whichever of them owe choices — so a marker written here can never
        // under-deliver part of a `count: N` batch, which is the mirror bug of
        // the duplicate (a marker written at the Op's checkpoint BEFORE the call
        // would short-circuit the whole Op on re-entry and create nothing).
        // Same idempotent-commit idiom `castDuringResolution` uses, keyed on
        // this Op's own checkpointed position.
        const doneKey = `#createToken:${ctx.getScriptCheckpoint() ?? 0}`;
        const alreadyCreated = ctx.recallChoice(doneKey);
        if (alreadyCreated !== undefined) {
            if (op.bind && alreadyCreated.length > 0) {
                bindSnapshot(ctx, op.bind, {
                    type: "permanent",
                    id: alreadyCreated[alreadyCreated.length - 1],
                });
            }
            if (op.bindAll && alreadyCreated.length > 0) {
                ctx.noteChoice(op.bindAll, alreadyCreated.slice());
            }
            return;
        }
        const count = op.count === undefined ? 1 : resolveValue(ctx, op.count);
        // no-op (CR 107.1b): no positive amount to act with.
        if (count === undefined || count <= 0) return;
        // CR 111.9 / 122.1 — resolve any dynamic
        // `entersWith.counters` amount (an `EffectValue` — a literal, a bound
        // ref, a `count` construct, …) into a plain number before handing the
        // spec to `ctx.createToken` (`TokenSpec.entersWith.counters[].count`
        // is already-resolved, matching every other Op's "resolve values
        // through the interpreter, hand primitives plain data" convention).
        // Destructured OUT of the spread (not overwritten in place) so the
        // resulting object's `entersWith` field carries the resolved
        // (number-typed) shape, not the source `EffectValue`-typed one. A
        // counter that doesn't resolve (uncaptured binding) or resolves to
        // ≤0 is dropped — CR 122's "put N counters" with N ≤ 0 is a no-op,
        // mirroring the `counters` Op itself.
        // CR 707.2 — `EffectTokenSpec.triggeredAbilities` is a
        // RESTRICTED, JSON-pure descriptor array (`TokenTriggeredAbility[]`),
        // NOT `TriggeredAbility[]` itself (`matches` is a required closure no
        // JSON-pure literal can supply) — so unlike `activatedAbilities`
        // (structurally compatible, spread through as-is), this field needs
        // an EXPLICIT conversion step before it can satisfy `TokenSpec`.
        // Destructured OUT of the spread for the same reason `entersWith` is:
        // the resolved (real-`TriggeredAbility`) shape must replace the
        // source descriptor shape, not sit alongside it.
        // CR 208.2 — `power` / `toughness` are `EffectValue`s,
        // resolved here into plain numbers for the same reason `entersWith`
        // is destructured out below: `TokenSpec` takes already-resolved data.
        // An X/X token whose X does not resolve (a ref naming a binding this
        // resolution never captured — Skyclave Apparition's leave-trigger when
        // its ETB exiled nothing) creates NO token at all (CR 608.2b), rather
        // than a 0/0 that the lethal-damage SBA would wipe a moment later.
        const {
            entersWith: rawEntersWith,
            triggeredAbilities: rawTriggeredAbilities,
            power: rawPower,
            toughness: rawToughness,
            ...restToken
        } = op.token;
        const power =
            rawPower === undefined ? undefined : resolveValue(ctx, rawPower);
        const toughness =
            rawToughness === undefined
                ? undefined
                : resolveValue(ctx, rawToughness);
        if (
            (rawPower !== undefined && power === undefined) ||
            (rawToughness !== undefined && toughness === undefined)
        ) {
            // no-op (CR 101.3): nothing it names resolves, so it is ignored.
            return;
        }
        const resolvedCounters = rawEntersWith?.counters
            ?.map((c) => {
                const n = resolveValue(ctx, c.count);
                return n !== undefined && n > 0
                    ? { type: c.type, count: n }
                    : undefined;
            })
            .filter(
                (c): c is { type: string; count: number } => c !== undefined
            );
        const token: TokenSpec = {
            ...restToken,
            ...(power === undefined ? {} : { power }),
            ...(toughness === undefined ? {} : { toughness }),
            ...(resolvedCounters?.length || rawEntersWith?.asEnters?.length
                ? {
                      entersWith: {
                          ...(resolvedCounters && resolvedCounters.length > 0
                              ? { counters: resolvedCounters }
                              : {}),
                          // CR 614.1c (ADR 0100 D3) — pure data, forwarded
                          // verbatim; nothing to resolve.
                          ...(rawEntersWith?.asEnters
                              ? { asEnters: rawEntersWith.asEnters }
                              : {}),
                      },
                  }
                : {}),
            ...(rawTriggeredAbilities && rawTriggeredAbilities.length > 0
                ? {
                      triggeredAbilities: resolveTokenTriggeredAbilities(
                          rawTriggeredAbilities
                      ),
                  }
                : {}),
        };
        // CR 303.4i — "attached to <object>": an object that is gone is one the
        // Aura token can't enchant, so the token isn't created.
        let attachToId: string | undefined;
        if (op.attachTo) {
            const host = resolveObjectRef(ctx, op.attachTo);
            // no-op (CR 303.4i): the object is gone.
            if (host?.type !== "permanent") return;
            attachToId = host.id;
        }
        const ids = ctx.createToken(
            token,
            controllerId,
            count,
            undefined,
            attachToId
        );
        // ADR 0100 D5 — commit the whole batch exactly once (see `doneKey`
        // above). Recorded even when `ids` is empty so a zero-token call is not
        // re-run either.
        ctx.noteChoice(doneKey, ids);
        // issue #1202 — snapshot the LAST created token so a follow-up Op
        // (Cori-Steel Cutter's optional `attach`) can act on the specific
        // just-created permanent. Mirrors `destroy`/`exile`/`moveZone`'s own
        // `bind` (same snapshot-family binding, `bindSnapshot`).
        if (op.bind && ids.length > 0) {
            bindSnapshot(ctx, op.bind, {
                type: "permanent",
                id: ids[ids.length - 1],
            });
        }
        // Every created token as a PICKS binding (`mill.bindAll`'s shape) —
        // "sacrifice THEM" (Mobilize, CR 702.181a). Uncaptured when nothing
        // was created, so a reader skips.
        if (op.bindAll && ids.length > 0) {
            ctx.noteChoice(op.bindAll, ids.slice());
        }
    },
    // CR 707.2 + CR 111.1 (issue #1459) — create token COPIES of a runtime
    // source permanent. The copy sibling of `createToken` (ADR 0045): the
    // source is read live and the same copy machinery Clone uses
    // (`SpellContext.createTokenCopyOf` → `applyCopy`) stamps its copiable
    // characteristics onto a fresh token — a runtime object read no JSON-pure
    // token spec can express, which is why it is its own Op. `source` resolves
    // through `resolveObjectRef` (an announced target slot OR a `ref` to a
    // permanent bound earlier in the same script — the createToken→copy bind
    // chain). The resolving source's instance id is passed as `createdBy` so
    // the token carries provenance (Dance of Many's leave-linkage). Skipped
    // when the controller can't be resolved, the count is non-positive /
    // unresolved (CR 707.1 — creates nothing), or the source has left the
    // battlefield (CR 608.2b — the copy fizzles).
    // CR 707.2 / 611.2a (issue #3236) — an existing permanent becomes a copy
    // of another, indefinitely or until `duration`. A thin declarative skin
    // over `SpellContext.becomeCopyOf`'s `recipient` form, the ONE copy path
    // Clone and Vesuvan already use (ADR 0045). CR 608.2b — skipped when
    // either object is gone; skipped too when both name the same permanent (a
    // copy of itself changes no copiable value, and must not be recorded as a
    // timed effect whose expiry would then fire for nothing).
    becomeCopy(ctx, op) {
        const recipient = resolveObjectRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!recipient || recipient.type !== "permanent") return;
        const placement = {
            permanentId: recipient.id,
            ...(op.duration ? { duration: op.duration } : {}),
            ...(op.forAsLongAs === "source-remains-attached"
                ? { whileAttached: true as const }
                : {}),
        };
        if ("exiledWithSource" in op.source) {
            const picked = pickLinkedExileCard(ctx, op.source.types);
            if (picked === "suspend") return "suspend";
            // no-op (CR 609.3): no card of the named type is linked.
            if (picked === undefined) return;
            ctx.becomeCopyOf(picked, copyOptionsFromExcept(ctx, op.except), {
                ...placement,
                sourceZone: "exile",
            });
            return;
        }
        const source = resolveObjectRef(ctx, op.source);
        if (
            !source ||
            (source.type !== "permanent" && source.type !== "graveyard-card")
        ) {
            // no-op (CR 608.2b): the object is gone or no longer legal.
            return;
        }
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (recipient.id === source.id) return;
        ctx.becomeCopyOf(source.id, copyOptionsFromExcept(ctx, op.except), {
            ...placement,
            ...(source.type === "graveyard-card"
                ? { sourceZone: "graveyard" as const }
                : {}),
        });
    },
    createTokenCopy(ctx, op) {
        const controllerId = resolvePlayerRef(ctx, op.controller);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (controllerId === undefined) return;
        // CR 614.12a / 707.6 / ADR 0100 D5 — REPLAY SAFETY, the same marker
        // `createToken` above carries and for the same reason (issue #2558): a
        // token copy whose entry parks on the COPIED card's "as it enters"
        // choices suspends the resolution, and resume re-executes this Op at
        // exactly the resume position. Without a done-marker every re-entry
        // would create another `count` copies — and because the whole
        // `count` loop below runs to completion before `runOpList` notices the
        // rise in the parked count, "creating more than one token copy owes
        // each token its own choices exactly once" needs the marker written
        // AFTER the loop, for the whole batch, never per iteration (a marker
        // written at the Op's checkpoint before the loop is the mirror bug: it
        // would short-circuit the whole Op on re-entry and create nothing).
        const doneKey = `#createTokenCopy:${ctx.getScriptCheckpoint() ?? 0}`;
        const alreadyCreated = ctx.recallChoice(doneKey);
        if (alreadyCreated !== undefined) {
            if (op.bindAll && alreadyCreated.length > 0)
                ctx.noteChoice(op.bindAll, alreadyCreated.slice());
            if (op.bind && alreadyCreated.length > 0) {
                bindSnapshot(ctx, op.bind, {
                    type: "permanent",
                    id: alreadyCreated[alreadyCreated.length - 1],
                });
            }
            return;
        }
        const count = op.count === undefined ? 1 : resolveValue(ctx, op.count);
        // no-op (CR 107.1b): no positive amount to act with.
        if (count === undefined || count <= 0) return;
        let source = resolveObjectRef(ctx, op.source);
        // CR 608.2b / 702.129a (issue #2339) — `$source` recovery for an
        // ability whose source is NOT on the battlefield. The implicit
        // `$source` snapshot is only seeded for a battlefield source
        // (`runEffectScript`), and Eternalize's own COST exiles the card from
        // the graveyard before the ability resolves — so the generic ref
        // resolves to nothing and the copy would silently fizzle. Mirrors the
        // recovery `moveZone` already does for Ashen Ghoul: fall back to the
        // ability's own instance id and locate the card in exile (the
        // Eternalize shape) or the graveyard.
        //
        // The recovery is the ONLY path that may read a non-battlefield
        // source, so it is flagged here and passed as an explicit per-call opt
        // below — every other caller keeps `createTokenCopyOf`'s documented
        // CR 608.2b fizzle when its source has left the battlefield.
        let recoveredLastKnown = false;
        // CR 608.2h — "the effect uses the current information of that object
        // if it's in the public zone it was EXPECTED to be in; if it's no
        // longer in that zone … the effect uses the object's last known
        // information." Which zone the ability EXPECTED is what splits the two
        // recoveries below, and they are mutually exclusive.
        //
        // The split is on the ability's own DECLARATION
        // (`activateFromGraveyard`, read through `ctx.abilityActivatedFromGraveyard`),
        // never on where the card is found: a battlefield permanent answered
        // with Path to Exile is found in exile and is emphatically not the
        // Eternalize shape. Same reasoning `payExileThisCost` records at its
        // own site — a declared discriminator cannot fail open the way "look
        // for it somewhere" would.
        let lastKnownCopiable = false;
        if (!source && "ref" in op.source && op.source.ref === "$source") {
            const gid = ctx.sourceInstanceId;
            if (ctx.abilityActivatedFromGraveyard) {
                // (a) The graveyard-activated shape (CR 702.129a, issue #2339).
                // The ability's own activation COST moved the card out of the
                // graveyard (Eternalize exiles it), so the card sitting in
                // exile — or still in the graveyard — IS the object "this card"
                // names, and its copiable values are its printed ones
                // (CR 707.2). Never the LKI store: the permanent this card once
                // was is a different object (CR 400.7).
                const owner =
                    ctx.getExileCardOwner(gid) ??
                    ctx.getGraveyardCardOwner(gid);
                if (owner !== undefined) {
                    source = {
                        type: "graveyard-card",
                        id: gid,
                        playerId: owner,
                    };
                    recoveredLastKnown = true;
                }
            } else {
                // (b) The battlefield-sourced shape — the CR 608.2h / 111.12
                // family this store exists for (ADR 0086): an ability naming
                // its own source ("when this creature dies, create a token
                // that's a copy of it"; Splinter Twin's granted "create a token
                // that's a copy of it"). The permanent expected on the
                // battlefield is gone, so the copiable values it last had THERE
                // are the reading — and they must beat whatever card now sits
                // in the graveyard or exile, because `revertCopy` /
                // `revertTransform` / the CR 708.9 reveal restored that card's
                // printed identity on the way out.
                //
                // A card carrier is still built when the card is in a public
                // zone: it is the fallback for a source with no LKI entry at
                // all. `createTokenCopyOf` consults the store first and this
                // second.
                const cardOwner =
                    ctx.getGraveyardCardOwner(gid) ??
                    ctx.getExileCardOwner(gid);
                source =
                    cardOwner !== undefined
                        ? {
                              type: "graveyard-card",
                              id: gid,
                              playerId: cardOwner,
                          }
                        : // In no public zone at all — bounced to a hand,
                          // shuffled away, or a TOKEN the CR 704.5d sweep
                          // removed from state outright. The carrier only has
                          // to name the id; `createTokenCopyOf` is the one
                          // authority on whether the store holds an entry, and
                          // creates nothing when it does not.
                          { type: "permanent", id: gid };
                recoveredLastKnown = cardOwner !== undefined;
                lastKnownCopiable = true;
            }
        }
        // CR 608.2h — "create a token that's a copy of that creature", the
        // permanent the firing event names, gone before the ability resolved:
        // the same store, and no card fallback, since a permanent that left
        // always has an entry there.
        if (!source && "ref" in op.source && isEventRef(op.source.ref)) {
            const named = resolveEventRef(ctx, op.source.ref);
            if (named?.family === "object") {
                source = { type: "permanent", id: named.id };
                lastKnownCopiable = true;
            }
        }
        // CR 608.2h / 400.2 (issue #10557) — a source that RESOLVED to a card
        // in a public non-battlefield zone: a bound ref to a card this script
        // itself moved there ("exile an artifact or creature card from your
        // hand. If you do, create a token that's a copy of the exiled card"),
        // or an announced graveyard-card target. Exile/graveyard is the zone
        // the effect expects that card in, so its current copiable values are
        // the reading (CR 707.2) — opt in to `createTokenCopyOf`'s public-zone
        // widening instead of the battlefield-only fizzle. A card that never
        // got there (a replacement moved it elsewhere, or it is still in a
        // hand) resolves to no carrier or a `hand-card` one, so no token is
        // created — which is "If you do" for free.
        //
        // Known edge, no card today: a ref bound to a BATTLEFIELD permanent
        // that the script then exiles also resolves to this carrier (the
        // issue #1401 blink fallback in `resolveObjectRef`). CR 608.2h wants
        // that object's last known information (`lastKnownCopiable`), not
        // the card's printed values in exile; a blink-then-copy card must
        // add that opt-in before it ships.
        if (source?.type === "graveyard-card") recoveredLastKnown = true;
        // The `graveyard-card` carrier is the generic "card sitting in a
        // non-battlefield zone" selection shape (see `moveZone`); either
        // carrier names an instance id `createTokenCopyOf` can locate.
        if (
            !source ||
            (source.type !== "permanent" && source.type !== "graveyard-card")
        ) {
            // no-op (CR 608.2b): the object is gone or no longer legal.
            return;
        }
        // CR 508.4 (issue #1195) — "create a TAPPED and ATTACKING token
        // that's a copy of…" (Satya, Aetherflux Genius). Passed straight
        // through to `createTokenCopyOf`'s own entry-state opts; omitted
        // entirely (undefined) when neither flag is set, matching every
        // caller before this issue (Dance of Many).
        //
        // CR 707.2's "except" clause (issue #2339) maps 1:1 onto the SAME
        // `CopyEffectOptions` `applyCopy` already interprets — Eternalize's
        // "except it's a 4/4 black Zombie … with no mana cost" needs no new
        // execution path, and Embalm (CR 702.128a) is the same call with a
        // different `except`.
        const except = op.except;
        const opts =
            op.entersTapped ||
            op.entersAttacking ||
            except ||
            recoveredLastKnown ||
            lastKnownCopiable
                ? {
                      entersTapped: op.entersTapped,
                      entersAttacking: op.entersAttacking,
                      ...(recoveredLastKnown
                          ? { lastKnownFromGraveyardOrExile: true }
                          : {}),
                      ...(lastKnownCopiable ? { lastKnownCopiable: true } : {}),
                      ...copyOptionsFromExcept(ctx, except),
                  }
                : undefined;
        const createdIds: string[] = [];
        for (let i = 0; i < count; i++) {
            const id = ctx.createTokenCopyOf(
                source.id,
                controllerId,
                ctx.sourceInstanceId,
                opts
            );
            if (id !== undefined) createdIds.push(id);
        }
        // ADR 0100 D5 — commit the whole batch exactly once (see `doneKey`
        // above). Recorded even when nothing was created (a source that left
        // the battlefield, CR 608.2b) so a zero-copy call is not re-run either.
        ctx.noteChoice(doneKey, createdIds);
        // Every copy as a PICKS binding (`createToken.bindAll`'s shape); a
        // `forEach` around this Op unions its members' lists.
        if (op.bindAll && createdIds.length > 0)
            ctx.noteChoice(op.bindAll, createdIds.slice());
        // issue #1202 — snapshot the LAST created copy so a follow-up Op can act
        // on the specific just-created permanent (mirrors `createToken`'s bind).
        const lastId = createdIds[createdIds.length - 1];
        if (op.bind && lastId !== undefined) {
            bindSnapshot(ctx, op.bind, { type: "permanent", id: lastId });
        }
    },
    // CR 114 (issue #1221) — create a command-zone emblem owned by the resolved
    // controller (default the ability's controller). The granted abilities live
    // in the emblem registry, keyed by `op.emblem`; `SpellContext.createEmblem`
    // appends the pure-data instance to `GameState.emblems`.
    emblem(ctx, op) {
        const ownerId = resolvePlayerRef(ctx, op.controller ?? "controller");
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (ownerId === undefined) return;
        ctx.createEmblem(op.emblem, ownerId);
    },
    // CR 726.1 (issue #1199) — crown a player the monarch. A thin declarative
    // skin over the single SpellContext primitive `becomeMonarch`, ONE
    // execution path (ADR 0045). Skipped when the player ref cannot be
    // resolved (CR 608.2b).
    becomeMonarch(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.controller ?? "controller");
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (playerId === undefined) return;
        ctx.becomeMonarch(playerId);
    },
    // CR 613.1b (issue #848) — change control of a permanent (layer 2). A thin
    // declarative skin over the single SpellContext primitive `gainControl`,
    // ONE execution path (ADR 0045): the resolved `target` permanent moves to
    // the resolved new `controller`; `duration` maps to the `ControlChangeCondition`
    // the conditional-control SBA reverts (omitted = an indefinite reassignment).
    // Skipped when the target is gone / not a permanent (CR 608.2b —
    // `resolveObjectRef` returns undefined) or the controller cannot be resolved
    // (`resolvePlayerRef` returns undefined); the primitive itself also no-ops
    // when the target left the battlefield or is already under that controller.
    gainControl(ctx, op) {
        const target = resolveObjectRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target) return;
        const controllerId = resolvePlayerRef(ctx, op.controller);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (controllerId === undefined) return;
        // CR 611.2a + CR 514.2 — a turn-long change ends at the cleanup step,
        // with no condition for the SBA to watch.
        if (op.duration === "until-end-of-turn") {
            ctx.gainControlUntilEndOfTurn(target, controllerId);
            return;
        }
        ctx.gainControl(
            target,
            controllerId,
            gainControlCondition(op.duration, controllerId)
        );
    },
    tapUntap(ctx, op) {
        const target = resolveObjectRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target) return;
        if (op.action === "tap") {
            ctx.tap(target);
        } else {
            ctx.untap(target);
        }
        // issue #1416 — capture the tapped/untapped permanent's
        // power/toughness/controller as last-known information (CR 608.2h)
        // WITHOUT a zone change, via the same snapshot path destroy/exile use.
        // Backlash: taps a creature, then deals `$bound.power` damage to its
        // `$bound.controller`. Read here while the permanent is still on the
        // battlefield (tap/untap never moves it).
        if (op.bind) bindSnapshot(ctx, op.bind, target);
    },
    // CR 302.6 / 502.1 (PRD #795) — arm a one-shot "doesn't untap during its
    // controller's next untap step" flag on a permanent. A thin adapter over
    // `SpellContext.skipNextUntap`: stamps the instance flag consumed by (and
    // cleared after) exactly one untap step. Skipped when the referenced
    // permanent has left the battlefield (CR 608.2b).
    skipNextUntap(ctx, op) {
        const target = resolveObjectRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target) return;
        ctx.skipNextUntap(target);
    },
    // CR 502.3 (issue #5509) — "during your next untap step, return it to its
    // owner's hand." A thin adapter over `SpellContext.returnToHandAtNextUntap`:
    // marks the permanent with the resolving controller; that player's next
    // untap step performs the return. Skipped when it has left (CR 609.3).
    returnToHandAtNextUntap(ctx, op) {
        const target = resolveObjectRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target) return;
        ctx.returnToHandAtNextUntap(target, ctx.controller);
    },
    // CR 701.20a (issue #920, #682) — reveal `player`'s hand, or a searched-up
    // card, to every player. TWO halves, ONE reveal (ADR 0026), fired together
    // here so no card can get one without the other (issue #3425):
    //   - `markKnownToAll` is the PERSISTENT grant — every player is stamped
    //     into the cards' `knownTo`, so the wire projection shows the real
    //     card instead of nulling the slot, and keeps showing it until an
    //     uncertainty event clears it;
    //   - `notifyReveal` (kind "reveal", audience = every player) is the
    //     TRANSIENT dialog — CR 701.20a's "show that card to all players for a
    //     brief time", which is the only part of a reveal an opponent can
    //     actually NOTICE happening.
    // Pairing them HERE, at the one executor all 31 shipped `reveal` cards
    // funnel through, is what makes this class-level: not a single card
    // definition opts in, and a future one cannot forget. It is deliberately
    // NOT folded into `markKnownToAll` itself — `lookDistribute`,
    // `revealAndCategorize` and the `library-top` set selector all call that
    // primitive while owning their own (or no) dialog, so folding would
    // double-pop there.
    // Was opt-in until issue #3425: the argument was that a reveal tied to a
    // following picker (Thoughtseize) shows its picker and needs no timed
    // dialog. That reasoning covered the PICKER's owner only — the player
    // whose hand is revealed, and every other player, saw nothing at all, and
    // the sibling reveal-shaped Ops (`revealTopAndRoute`, `revealUntilMatch`,
    // `digMatchingToHand`, `explore`) had notified all along. The
    // inconsistency, not the picker, was the defect.
    reveal(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (playerId === undefined) return;
        // issue #945 — the tutor "search …, reveal it, put it into your hand"
        // clause (CR 701.20): reveal the SPECIFIC card(s) a preceding
        // search-library `choice` bound, not the whole hand. `markKnownToAll`
        // takes arbitrary instance ids and scans library+hand, so stamping the
        // picked card while it is still in the library (before the moveZone)
        // makes it known to everyone; the knowledge rides the move into hand
        // and survives the trailing shuffle (which only clears knowledge of
        // cards still in the library). Nothing found ⇒ binding never captured
        // ⇒ no-op (CR 608.2b).
        if ("cards" in op) {
            const ids = resolvePicks(ctx, op.cards);
            // no-op (CR 609.3): nothing left to act on; it does what it can.
            if (!ids || ids.length === 0) return;
            revealToAllPlayers(ctx, playerId, ids);
            return;
        }
        // issue #3808 — the WHOLE-LIBRARY reveal (CR 701.20a, Guided Passage:
        // "Reveal the cards in your library"). The same `markKnownToAll` +
        // `notifyReveal` pair, over the library instead of the hand: every
        // card is stamped known to every player, which is what
        // `knownLibraryIndices` reads to hand the pile over face-up and what
        // `determinize` reads to stop re-dealing it (ADR 0026). CR 400.2
        // keeps the ZONE hidden regardless, and the trailing shuffle clears
        // the stamp again (CR 701.20d). `bind` records the revealed set as a
        // picks binding so a following `choose-library-card` pick can name
        // exactly what was shown and nothing else — the invariant the
        // validator checks rather than trusting.
        if (op.zone === "library") {
            // `count` stops the reveal at the top cards, the same stamp and
            // dialog over a shorter list.
            const libraryIds =
                op.count === undefined
                    ? ctx.getLibraryCards(playerId).map((c) => c.id)
                    : ctx.peekLibraryTop(playerId, op.count);
            if (libraryIds.length === 0) return; // CR 608.2b — empty library
            revealToAllPlayers(ctx, playerId, libraryIds);
            if (op.bind) ctx.noteChoice(op.bind, libraryIds);
            return;
        }
        // ONE card at random (CR 701.20a). The primitive draws from the
        // seeded PRNG exactly once; the picked card then gets the same
        // known-to-all stamp + all-players dialog as every other reveal shape,
        // and its id is the binding.
        if ("random" in op) {
            const picked = ctx.revealRandomHandCard(playerId);
            // no-op (CR 609.3): nothing left to act on; it does what it can.
            if (picked === undefined) return; // empty hand — nothing revealed
            revealToAllPlayers(ctx, playerId, [picked]);
            ctx.noteChoice(op.bind, [picked]);
            return;
        }
        const ids = ctx.getHandIds(playerId);
        if (ids.length === 0) return; // CR 608.2b — nothing to reveal
        revealToAllPlayers(ctx, playerId, ids);
    },
    // CR 400.11b + CR 701.20a — "You may reveal a <filter> card you own from
    // outside the game and put it into your hand." The pool is hidden, so the
    // filter is precomputed into the pick's allow-list here, as a hidden
    // library search's is (an empty list is still a pick: see below). The pick SUSPENDS once; on the replay the picked
    // card moves into hand FIRST and is revealed there, because
    // `markKnownToAll` stamps cards in a hand or library and an
    // outside-the-game card is in neither until it arrives.
    bringFromOutsideGame(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        if (playerId === undefined) return; // CR 609.3
        const filter = op.filter;
        const candidateIds = ctx
            .getOutsideGameCards(playerId)
            .filter(
                (c) => filter === undefined || matchesCardFilter(ctx, c, filter)
            )
            .map((c) => c.id);
        // Raised even when nothing matches (an empty "you may"): whether the
        // pick appears must not tell the other players what the hidden pool
        // holds.
        const picks = ctx.requestOutsideGameCard({
            playerId,
            // Fixed: the pipeline keys on `step:choiceId`, and `step` IS this
            // Op's checkpointed position.
            choiceId: "outside-game",
            candidateIds,
            prompt: op.prompt,
        });
        if (picks === undefined) return "suspend";
        const [picked] = picks;
        // no-op (CR 608.2c): a step the text makes conditional is not taken.
        if (picked === undefined) return; // "you may" — declined
        // no-op (CR 609.3): nothing left to act on; it does what it can.
        if (!ctx.bringFromOutsideGameToHand(playerId, picked)) return;
        revealToAllPlayers(ctx, playerId, [picked]);
    },
    // CR 400.2 look (Urza's Bauble) — "Look at a card at random in
    // `player`'s hand": a PRIVATE look. A thin adapter over the two
    // SpellContext primitives `lookRandomHandCard` (seeded-PRNG pick + private
    // `markKnown` to the looker) and `notifyReveal` (the transient look dialog,
    // audience = the looker ALONE). `looker` defaults to the resolving
    // controller (CR 113.7). No-op on an empty hand (the primitive returns
    // undefined, CR 608.2b) or an unresolvable player ref. Distinct from the
    // public `reveal` Op above (CR 701.20, `markKnownToAll`).
    lookRandomHand(ctx, op) {
        const ownerId = resolvePlayerRef(ctx, op.player);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (ownerId === undefined) return;
        const lookerId = resolvePlayerRef(ctx, op.looker ?? "controller");
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (lookerId === undefined) return;
        const picked = ctx.lookRandomHandCard(ownerId, lookerId);
        if (picked === undefined) return; // empty hand — CR 608.2b
        ctx.notifyReveal([lookerId], [picked], ctx.sourceCardId, "look");
    },
    // CR 400.2 look (issue #2383, Elite Spellbinder) — "look at target
    // opponent's hand": a PRIVATE look at the WHOLE hand. The whole-hand
    // sibling of `lookRandomHand` above and the private counterpart of the
    // public `reveal` Op (CR 701.20, `markKnownToAll`): every card currently
    // in `player`'s hand is stamped known to `looker` ALONE (`markKnown`, ADR
    // 0026) and the transient look dialog is enqueued for that one player
    // (`notifyReveal` kind "look"). Distinct from the exposure a following
    // `choice(zone: "hand", zoneOwnerId: …)` already grants its chooser while
    // the pick is head-of-queue (`handPickExposed`, issue #1698): the look is
    // its own game action, it happens even when the filtered pick never
    // raises (CR 608.2b — an all-lands hand under a nonland filter), and the
    // knowledge outlives the pick window. `looker` defaults to the resolving
    // controller (CR 113.7). No-op on an empty hand or an unresolvable player
    // ref (CR 608.2b).
    lookHand(ctx, op) {
        const ownerId = resolvePlayerRef(ctx, op.player);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (ownerId === undefined) return;
        const lookerId = resolvePlayerRef(ctx, op.looker ?? "controller");
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (lookerId === undefined) return;
        const ids = ctx.getHandIds(ownerId);
        if (ids.length === 0) return; // empty hand — CR 608.2b
        ctx.markKnown(ownerId, ids, lookerId);
        ctx.notifyReveal([lookerId], ids, ctx.sourceCardId, "look");
    },
    // CR 201.3 / 202.3 (issue #1085) — "chooses a card name" as part of
    // resolution. A thin adapter over `SpellContext.requestNameCard`, one
    // execution path (ADR 0045): SUSPENDS like `choice`/`mayPay` — the
    // binding name doubles as the choiceId (unique within the script,
    // validator-enforced), so the stored chosen name IS the NAME-family
    // binding a later `EffectCardFilter.name` bare ref reads back.
    // CR 701.38 (issue #2071) — the whole vote lives in `runVote` (below).
    vote: runVote,
    nameCard(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        if (playerId === undefined) return; // CR 608.2b — chooser gone, skip
        const named = ctx.requestNameCard({
            playerId,
            choiceId: op.bind,
            prompt: op.prompt,
            nameRestriction: op.nameRestriction,
        });
        if (named === undefined) return "suspend"; // enqueued — wait
        // CR 607.2d — remembered on the source for its linked "the chosen
        // name" ability. `$source` resolves only while the source is still the
        // same object on the battlefield (CR 400.7).
        if (op.recordOnSource === true) {
            const source = resolveObjectRef(ctx, { ref: SOURCE_BINDING });
            if (source?.type === "permanent")
                ctx.setChosenName(source.id, named);
        }
    },
    // CR 205.3m (issue #3721) — "Choose a creature type." DURING resolution,
    // the `nameCard` sibling for creature types. A thin adapter over
    // `SpellContext.requestOptionChoice` (ADR 0045, one execution path): the
    // whole CR 205.3m table becomes the option list, each option carrying
    // `subtype` — the channel the as-enters `{ kind: "subtypes" }` family
    // already uses, so the client's combobox and the bot's `subtypeModePrior`
    // serve it with no new wiring. SUSPENDS like `nameCard`: the binding name
    // doubles as the `choiceId` (unique within the script,
    // validator-enforced), so the stored option id — which IS the subtype
    // string — is the binding an `EffectCardFilter.subtype` bare ref reads
    // back.
    chooseCreatureType(ctx, op) {
        // CR 205.3m (issue #3809) — "a creature type other than Wall": the
        // excluded types are simply not offered, so the submit check against
        // the entry's own options refuses them as well.
        const exclude = op.exclude;
        return requestSubtypeChoice(
            ctx,
            op,
            exclude === undefined || exclude.length === 0
                ? CREATURE_TYPE_OPTIONS
                : CREATURE_TYPE_OPTIONS.filter(
                      (o) => !exclude.includes(o.subtype)
                  )
        );
    },
    // CR 205.3i — "Choose a land type" during resolution, the land-type
    // sibling of `chooseCreatureType` over the same core; with `basic`, CR
    // 305.6's five basic land types only ("a basic land type", Vision Charm).
    chooseLandType(ctx, op) {
        return requestSubtypeChoice(
            ctx,
            op,
            op.basic === true ? BASIC_LAND_TYPE_OPTIONS : LAND_TYPE_OPTIONS
        );
    },
    // CR 701.20a reveal / CR 401.4 look (issue #1085) — deterministic
    // sibling of `lookDistribute`: reveal the top `look` cards to EVERY player,
    // put every matching card into hand with NO player choice (the filter
    // alone decides), and send the rest to `destination`. One execution
    // path, no suspension (the choice-driven half of this shape is
    // `lookDistribute`'s job).
    digMatchingToHand(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        if (playerId === undefined) return; // CR 608.2b — player gone, skip
        const look = resolveValue(ctx, op.look);
        // no-op (CR 107.1b): no positive amount to act with.
        if (look === undefined || look <= 0) return;
        const topIds = ctx.peekLibraryTop(playerId, look);
        if (topIds.length === 0) return; // empty library — no-op (CR 608.2b)
        // CR 701.20a — reveal the WHOLE looked-at window to every player
        // BEFORE splitting it (distinct from lookDistribute's private look: there
        // is no chooser-only Pending Choice here to gate visibility on). Two
        // halves of one reveal (ADR 0026): `markKnownToAll` is the PERSISTENT
        // grant — the card keeps a face-up "eye" for its controller and stays
        // visible in an opponent's view even after it rides into hand (the
        // knowledge survives the zone move); `notifyReveal` (kind "reveal",
        // audience = every player) pops the TRANSIENT reveal dialog on both
        // clients, the public sibling of Urza's Bauble's private "look" popup.
        // Both are needed for a true reveal (Desperate Research; Dark
        // Confidant's look:1 match-all reveal-and-keep).
        ctx.markKnownToAll(playerId, topIds);
        ctx.notifyReveal(
            ctx.allPlayerIds.slice(),
            topIds,
            ctx.sourceCardId,
            "reveal"
        );
        const byId = new Map(
            ctx.getLibraryCards(playerId).map((c) => [c.id, c])
        );
        const matches: string[] = [];
        const rest: string[] = [];
        for (let i = 0; i < topIds.length; i++) {
            const id = topIds[i];
            const c = byId.get(id);
            if (c !== undefined && matchesCardFilter(ctx, c, op.filter)) {
                matches.push(id);
            } else {
                rest.push(id);
            }
        }
        for (let i = 0; i < matches.length; i++) {
            const id = matches[i];
            ctx.moveCardById(playerId, id, "library", "hand");
        }
        for (let i = 0; i < rest.length; i++) {
            const id = rest[i];
            ctx.moveCardById(playerId, id, "library", op.destination);
        }
        // `bind` (optional) — snapshot the FIRST card put into hand, mirrors
        // `lookDistribute`'s own bind (the card already sits in hand at this
        // point — no last-known-info need, `resolveObjectRef`'s hand-lookup
        // fallback re-reads it live).
        if (op.bind && matches.length > 0) {
            bindSnapshot(ctx, op.bind, {
                type: "hand-card",
                id: matches[0],
                playerId,
            });
        }
    },
    // CR 608.2 / 101.4 (issue #805) — mid-resolution player choice through
    // the existing Pending Choice pipeline. First execution enqueues the
    // choice and SUSPENDS the script; the resumed execution (after the
    // generic `submitResolutionChoice` commit) reads the picks back — they
    // are stored under this Op's binding name, which IS the picks binding.
    // `id` (issue #1282) — an optional author-supplied stable choiceId,
    // overriding `bind` for the WIRE-VISIBLE `PendingChoice.choiceId` (a
    // migrated card reproducing its `resolve()`-era literal id, e.g.
    // Bazaar of Baghdad's "bazaar-discard"). `bind` still names the picks
    // binding every later `{ ref: "$name" }` reads, so once `id` resolves the
    // picks they're mirrored into the `bind`-keyed binding too — see below.
    choice(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        if (playerId === undefined) return; // CR 608.2b — chooser gone, skip
        // issue #920 — the zone owner defaults to the chooser (every
        // pre-existing `choice` Op card), but a Thoughtseize/Duress-class
        // script names a DIFFERENT owner ("target player reveals their hand,
        // you choose a card from it"). Unresolvable owner skips like any
        // other missing player-ref target (CR 608.2b).
        const zoneOwnerId =
            op.zoneOwnerId === undefined
                ? playerId
                : resolvePlayerRef(ctx, op.zoneOwnerId);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (zoneOwnerId === undefined) return;
        // CR 608.2b (issue #2065) — a dynamic filter field (a `{ ref }` name)
        // that resolved to nothing can match no card, so there is nothing to
        // choose from and the Op is skipped. Resolved BEFORE the candidate
        // scan so the sentinel never reaches `requestChoice`, whose
        // `filter` is also the SERVER-side check on the submitted pick:
        // handing it an undefined filter there would fail open (any pick
        // accepted), which is precisely what the sentinel exists to prevent.
        const pickFilter = toPermanentFilter(ctx, op.filter);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (pickFilter === UNMATCHABLE_FILTER) return;
        const {
            available: poolSize,
            candidateIds: poolIds,
            wholeZone,
        } = choiceCandidates(
            ctx,
            op,
            zoneOwnerId,
            op.kind === "search-library" ? playerId : undefined
        );
        // CR 701.23a / 701.20a (issue #3808) — a CATEGORISED library pick
        // ("a land card of each basic land type"; "a creature card, a land
        // card, and a noncreature, nonland card"). The categories are
        // resolved over the pool `choiceCandidates` just produced — so
        // `filter` and `candidates` compose unchanged — and from here on the
        // choice's availability is the size of the MAXIMUM MATCHING, never
        // the raw candidate count: three Forests answer Gaea's Balance once,
        // not three times (CR 608.2b — never offer a pick that cannot be
        // made). The allow-list narrows to the union of the categories, so a
        // card answering none of them is looked at but never pickable.
        const categories = op.categories
            ? resolveChoiceCategories(ctx, op, zoneOwnerId, poolIds)
            : undefined;
        // CR 701.23a (issue #6475) — a pairwise-DISTINCT search ("up to four
        // cards with different names"): the ceiling is the number of distinct
        // keys among the cards the filter matched, and a card with no key
        // (no power) is looked at but never pickable (CR 701.23b — `count` is
        // only a ceiling).
        const distinctKeys =
            op.distinctBy !== undefined &&
            op.zone === "library" &&
            op.kind === "search-library" &&
            !categories
                ? resolveDistinctKeys(ctx, op, zoneOwnerId, poolIds)
                : undefined;
        // CR 202.3 — a cap on the picks' TOTAL mana value ("up to two
        // creature cards with total mana value 4 or less"): a card over the
        // cap alone is never pickable, and the ceiling is how many of the
        // cheapest candidates fit (CR 609.3).
        const manaValueCap =
            op.maxTotalManaValue !== undefined && op.zone === "graveyard"
                ? resolveManaValueCap(
                      ctx,
                      op.maxTotalManaValue,
                      zoneOwnerId,
                      poolIds
                  )
                : undefined;
        const available = categories
            ? maxCategorizedPicks(categories)
            : distinctKeys
              ? maxDistinctPicks(distinctKeys)
              : manaValueCap
                ? manaValueCap.available
                : poolSize;
        const candidateIds = categories
            ? categorizedEligibleIds(categories)
            : distinctKeys
              ? distinctEligibleIds(distinctKeys)
              : manaValueCap
                ? manaValueCap.candidateIds
                : poolIds;
        // CR 608.2b / 701.9b — clamp to what exists; nothing to choose from
        // means no choice at all (and no binding, so consumers skip too).
        // A plain number is an EXACT count; a `{ min, max }` range (issue
        // #677 — "you may…", "up to N…") clamps its max down to what's
        // available and floors its min at that same clamped max (so a
        // 0-available "you may" never asks for more than exists).
        //
        // CR 401.4 / 701.19a — the LIBRARY is the exception: searching it is
        // itself an action with an outcome the player is entitled to (they get
        // to LOOK at the whole library, and it then gets shuffled). Skipping
        // the choice because the filter matched nothing silently denied the
        // look — a fetchland with no basic left never showed the library at
        // all. So a library search with zero eligible cards still raises the
        // choice, as a 0-pick one: the client renders the full library with
        // every card inert and a Done that only shuffles.
        // CR 401.4 / 701.19a — scoped to the SEARCH kind, not to the zone
        // (issue #3205): the entitlement being protected is the look a search
        // grants, and `choose-library-card` grants none — its candidates are a
        // set someone else revealed. A zero-candidate revealed pick is simply
        // nothing to choose from, so it skips like every other empty choice
        // rather than raising a dead prompt at the opponent.
        // A range's ceiling, resolved once here (CR 608.2h). A computed one
        // at or below zero asks for no card at all — "for each creature
        // exiled this way" with none of theirs exiled — so nothing is raised,
        // not even the no-hit search below (CR 107.1b). A literal ceiling is
        // always positive (validator-enforced), so it never takes this exit.
        const ceiling = isChoiceCountRange(op.count)
            ? resolveValue(ctx, op.count.max)
            : undefined;
        // no-op (CR 107.1b): no positive amount to act with.
        if (isChoiceCountRange(op.count) && (ceiling ?? 0) <= 0) return;
        const searchWithNoHit =
            op.zone === "library" &&
            op.kind === "search-library" &&
            available === 0;
        // CR 701.23b / 701.23d (issue #3437) — a library search that states a
        // quality may find fewer (or none); a bare-quantity one may not. The
        // floor is derived from `filter`, not from the authored `count`.
        const searchFloor = (requestedMin: number) =>
            op.zone === "library" && op.kind === "search-library"
                ? librarySearchFloor(op.filter, requestedMin)
                : requestedMin;
        let count: number | { min: number; max: number };
        if (searchWithNoHit) {
            count = { min: 0, max: 0 };
        } else if (isChoiceCountRange(op.count)) {
            const max = Math.min(ceiling ?? 0, available);
            // no-op (CR 107.1b): no positive amount to act with.
            if (max <= 0) return;
            count = { min: Math.min(searchFloor(op.count.min), max), max };
        } else {
            // Issue #5559 — a computed exact count is resolved once, here,
            // as the choice is raised; an unresolvable or non-positive one
            // raises no choice (CR 107.1b).
            const exact = Math.min(resolveValue(ctx, op.count) ?? 0, available);
            // no-op (CR 107.1b): no positive amount to act with.
            if (exact <= 0) return;
            count =
                searchFloor(exact) === exact
                    ? exact
                    : { min: searchFloor(exact), max: exact };
        }
        // The binding name doubles as the choiceId by default: unique within
        // the script (validator-enforced) and stable across replays, so the
        // stored entry is exactly the picks binding. `op.id` (issue #1282)
        // overrides it — an author-supplied stable id for migration
        // equivalence — in which case the picks are mirrored below.
        const choiceId = op.id ?? op.bind;
        const picks = ctx.requestChoice({
            playerId,
            choiceId,
            kind: op.kind,
            zone: op.zone,
            // A `battlefield-or-stack` pool is wholly carried by its
            // `candidateIds`; a `PermanentFilter` has no reading for a spell
            // on the stack, so none rides the PendingChoice there.
            ...(op.zone === "battlefield-or-stack"
                ? {}
                : { filter: pickFilter }),
            count,
            prompt: op.prompt,
            // A no-hit library search carries an EMPTY allow-list, so the
            // client dims every card rather than making them all pickable
            // (an absent `candidateIds` means "unfiltered, all eligible").
            ...(searchWithNoHit
                ? { candidateIds: [] }
                : candidateIds
                  ? { candidateIds }
                  : {}),
            ...(op.zoneOwnerId !== undefined ? { zoneOwnerId } : {}),
            ...(op.allControllers ? { allControllers: true } : {}),
            // CR 701.23a — a search only over a pool that looked at the whole
            // library: `ChoicePoolResult.wholeZone` holds the invariant, never
            // `kind` alone (`PendingChoice.isSearch`).
            ...(op.kind === "search-library" &&
            op.zone === "library" &&
            wholeZone
                ? { isSearch: true }
                : {}),
            // CR 701.23a / 701.20a (issue #3808) — the resolved category
            // buckets ride the PendingChoice so the submit validator, the
            // client's per-click gate and the bot's candidate generator all
            // read the SAME bipartite legality (`gre/categorizedPick.ts`)
            // rather than three re-derivations of it. No `categoryRule`: a
            // library pick is `revealAndCategorize`'s INJECTIVE rule, because
            // the picked cards LEAVE the library — one card cannot be found
            // for two descriptions and then put onto the battlefield twice,
            // which is exactly what `chooseCategorized`'s COVER rule permits
            // for a dual land that merely stays where it is.
            ...(categories ? { categories } : {}),
            // CR 701.23a (issue #6475) — the key table rides the PendingChoice
            // so the submit validator, the client's click gate and the Bot
            // read the same `gre/distinctPick.ts` legality.
            ...(distinctKeys ? { distinctKeys } : {}),
            // CR 202.3 — the cap rides the PendingChoice so the submit
            // validator, the client's click gate and the Bot read the same
            // `gre/totalManaValuePick.ts` legality.
            ...(manaValueCap
                ? { maxTotalManaValue: op.maxTotalManaValue }
                : {}),
        });
        if (picks === undefined) return "suspend"; // enqueued — wait
        // issue #1282 — when `id` diverges from `bind`, `requestChoice`
        // stored/recalled the answer under `id`, but every later `{ ref:
        // "$name" }` recalls under `bind` (`resolvePicks` → `recallChoice`).
        // Mirror the resolved picks into the `bind`-keyed binding so those
        // reads keep working transparently — a no-op when `id` is omitted or
        // equals `bind`.
        if (choiceId !== op.bind) {
            ctx.noteChoice(op.bind, picks);
        }
        // "The other" (Barrin's Spite) — snapshot the single candidate the
        // chooser did NOT pick, so the follow-up clause can act on it. Which
        // announced slot that is depends on the choice, so no `{ target: n }`
        // can name it; a snapshot can, and every object-acting Op already
        // reads one. Left UNCAPTURED unless exactly one candidate remains, so
        // any other arrangement (nothing left, or several) simply skips
        // downstream (CR 608.2b) instead of silently picking one.
        if (op.bindOther) {
            const rest = (candidateIds ?? []).filter(
                (id) => !picks.includes(id)
            );
            if (rest.length === 1) {
                bindSnapshot(ctx, op.bindOther, {
                    type: "permanent",
                    id: rest[0],
                });
            }
        }
    },
    // CR 701.9 — discard cards. Routes through `discardCard` so the Library
    // of Leng replacement and CARD_DISCARDED triggers (Necropotence-style,
    // madness eligibility CR 702.35c) apply exactly as for imperative cards.
    // Without `cards` (issue #1279) — the bulk whole-hand shape: every card
    // currently in hand, iterated over a snapshot of ids so discarding
    // doesn't perturb the hand array mid-loop.
    discard(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (playerId === undefined) return;
        if (op.cards === undefined) {
            // issue #2713 — the filter shape ("discards all cards with that
            // name", Cabal Therapy): the same whole-hand walk, narrowed by the
            // shared `matchesCardFilter` matcher the `moveZone` bulk sweep
            // uses, and still discarding through `discardCard` so CR 701.9's
            // event (madness, Library of Leng, "whenever you discard") fires
            // for each one. The id list is snapshotted BEFORE the loop because
            // discarding mutates the hand.
            if (op.filter !== undefined) {
                const filter = op.filter;
                const matching = ctx
                    .getHandCards(playerId)
                    .filter((card) => matchesCardFilter(ctx, card, filter))
                    .map((card) => card.id);
                for (let i = 0; i < matching.length; i++) {
                    const id = matching[i];
                    ctx.discardCard(playerId, id);
                }
                return;
            }
            const idList = ctx.getHandIds(playerId);
            for (let i = 0; i < idList.length; i++) {
                const id = idList[i];
                ctx.discardCard(playerId, id);
            }
            return;
        }
        const ids = resolvePicks(ctx, op.cards);
        if (!ids) return; // binding never captured — CR 608.2b, skip
        for (let i = 0; i < ids.length; i++) {
            const id = ids[i];
            ctx.discardCard(playerId, id);
        }
    },
    // CR 117.3a / 118.4 (issue #806) — an optional "you may pay {cost}"
    // decision through the existing `may-pay` Pending Choice pipeline. First
    // execution enqueues the Pay/Skip choice and SUSPENDS; the resumed
    // execution (after the generic `submitMayPay` commit) reads the boolean
    // outcome back — `requestMayPay` stores it under this Op's binding name, so
    // the binding IS the may-pay answer. A later `if` predicate reads it.
    // `op.cost` may be the static `MayPayCost` union OR a dynamically-derived
    // mana cost (issue #1150 — `DynamicMayPayManaCost`, Flash's "pay its mana
    // cost reduced by {2}"); `resolveMayPayCost` resolves either shape into
    // the concrete `MayPayCost` `requestMayPay` consumes, skipping the whole
    // Op (CR 608.2b) when a dynamic cost's referenced object can't be found.
    //
    // `player: "any-player"` offers it to each player from the active one on
    // (CR 101.4) and stops at the first who pays. Each prompt is stored under
    // the binding name scoped to its player; the binding itself is written once
    // the answer is known.
    //
    // CR 121.3 — when the offered action is a draw (`offeredDraw`), the request
    // carries it, and a player who can't draw is not asked.
    mayPay(ctx, op, _cursor, next) {
        const draw = resolveOfferedDraw(ctx, op, next);
        const subject = mayPaySubject(ctx, op, next);
        if (op.player === "any-player") {
            const cost = resolveMayPayCost(ctx, op.cost);
            // no-op (CR 101.3): nothing it names resolves, so it is ignored.
            if (cost === MAY_PAY_COST_UNRESOLVABLE) return;
            const players = ctx.apNapOrder();
            for (let i = 0; i < players.length; i++) {
                const paid = ctx.requestMayPay({
                    playerId: players[i],
                    choiceId: `${op.bind}@any:${players[i]}`,
                    cost,
                    prompt: op.prompt,
                    ...(draw ? { offeredDraw: draw } : {}),
                    ...subject,
                });
                if (paid === undefined) return "suspend"; // enqueued — wait
                if (paid) {
                    ctx.noteChoice(op.bind, [MAYPAY_YES]);
                    return;
                }
            }
            ctx.noteChoice(op.bind, [MAYPAY_NO]);
            return;
        }
        const playerId = resolvePlayerRef(ctx, op.player);
        if (playerId === undefined) return; // CR 608.2b — payer gone, skip
        const resolvedCost = resolveMayPayCost(ctx, op.cost);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (resolvedCost === MAY_PAY_COST_UNRESOLVABLE) return;
        const paid = ctx.requestMayPay({
            playerId,
            // The binding name doubles as the choiceId (unique within the
            // script, validator-enforced), so the stored ["yes"|"no"] answer
            // IS the boolean binding read by `readBoolBinding`.
            choiceId: op.bind,
            cost: resolvedCost,
            prompt: op.prompt,
            ...(draw ? { offeredDraw: draw } : {}),
            ...subject,
        });
        if (paid === undefined) return "suspend"; // enqueued — wait
    },
    // CR 701.61a — forage: "Exile three cards from your graveyard or
    // sacrifice a Food." Only a half the player can perform in full is
    // offered (CR 118.3); none open = they cannot forage, nothing is asked.
    // The half pick, then the card pick, each suspend; the Op re-runs on
    // resume and reads the stored answers back, performing the half only once
    // every answer is in, so nothing moves twice. Having foraged,
    // `FORAGED` is queued and `bind` is true — the "If you do" evidence.
    forage(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player ?? "controller");
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (playerId === undefined) return; // forager gone, skip
        const graveyardIds = ctx.getGraveyardCards(playerId).map((c) => c.id);
        const foodIds = ctx.getBattlefieldIds(playerId, FORAGE_FOOD_FILTER);
        const halves = openForageHalves(graveyardIds.length, foodIds.length);
        const options: string[] = [...halves];
        if (op.optional && halves.length > 0) options.push(FORAGE_DECLINE);
        if (options.length === 0) {
            ctx.noteChoice(op.bind, [MAYPAY_NO]);
            return;
        }
        const half =
            options.length === 1
                ? options[0]
                : ctx.requestOptionChoice({
                      playerId,
                      choiceId: FORAGE_HALF_ID,
                      options: options.map((id) => ({
                          id,
                          label:
                              id === "exile" || id === "sacrifice"
                                  ? FORAGE_HALF_LABEL[id]
                                  : "Don't forage",
                      })),
                      prompt: "Forage: exile three cards from your graveyard or sacrifice a Food.",
                  });
        if (half === undefined) return "suspend"; // enqueued — wait
        if (half === "exile") {
            // A graveyard of exactly three leaves nothing to choose.
            const picks =
                graveyardIds.length === FORAGE_EXILE_COUNT
                    ? graveyardIds
                    : ctx.requestChoice({
                          playerId,
                          choiceId: FORAGE_EXILE_ID,
                          kind: "choose-graveyard-card",
                          zone: "graveyard",
                          count: FORAGE_EXILE_COUNT,
                          candidateIds: graveyardIds,
                          prompt: "Exile three cards from your graveyard.",
                      });
            if (picks === undefined) return "suspend"; // enqueued — wait
            // One instruction, one exile occurrence (`moveCardsById`); a
            // half not performed in full is no forage (CR 118.3).
            const moved = ctx.moveCardsById(
                playerId,
                picks,
                "graveyard",
                "exile"
            );
            if (moved.length < FORAGE_EXILE_COUNT) {
                ctx.noteChoice(op.bind, [MAYPAY_NO]);
                return;
            }
        } else if (half === "sacrifice") {
            const picks =
                foodIds.length === 1
                    ? foodIds
                    : ctx.requestChoice({
                          playerId,
                          choiceId: FORAGE_SACRIFICE_ID,
                          kind: "sacrifice-permanents",
                          zone: "battlefield",
                          filter: FORAGE_FOOD_FILTER,
                          count: 1,
                          candidateIds: foodIds,
                          prompt: "Sacrifice a Food.",
                      });
            if (picks === undefined) return "suspend"; // enqueued — wait
            // An answer that names no Food sacrifices nothing: no forage.
            if (picks.length === 0) {
                ctx.noteChoice(op.bind, [MAYPAY_NO]);
                return;
            }
            for (let i = 0; i < picks.length; i++) ctx.sacrifice(picks[i]);
        } else {
            ctx.noteChoice(op.bind, [MAYPAY_NO]);
            return;
        }
        ctx.noteForaged(playerId);
        ctx.noteChoice(op.bind, [MAYPAY_YES]);
    },
    // CR 107.3f (issue #1701) — a VARIABLE-amount mana payment. First execution
    // enqueues the `number-pick` choice and SUSPENDS; the resumed execution
    // (after the generic `submitNumberChoice` commit) reads the AMOUNT back —
    // `requestNumberChoice` stores it under this Op's binding name, so the
    // binding IS the amount paid, read by a later Op as an `EffectValue`
    // (`{ ref: "$paid" }`). The ceiling is the payer's spendable pool, applied
    // and re-validated at the submit boundary, so nothing about affordability
    // is decided here.
    payVariableMana(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        if (playerId === undefined) return; // CR 608.2b — payer gone, skip
        const paid = ctx.requestNumberChoice({
            // The binding name doubles as the choiceId (unique within the
            // script, validator-enforced), exactly as it does for `mayPay`, so
            // the stored answer IS the binding `readNumberBinding` reads.
            choiceId: op.bind,
            playerId,
            prompt: op.prompt,
            payMana: true,
        });
        if (paid === undefined) return "suspend"; // enqueued — wait
    },
    // CR 107.1c (issue #1421) — a BARE numeric nomination ("choose a number").
    // The same suspend/replay contract as `payVariableMana` above and the same
    // `number-pick` family, minus `payMana`: nothing is spent, so no CR 608.2g
    // mana window opens and the answer is bounded only by the authored range.
    //
    // `min` / `max` are `EffectValue`s resolved HERE, as the ability resolves
    // (CR 608.2), and passed onto the Pending Choice as plain integers — the
    // entry is what the submit validator, the client stepper and the bot
    // candidate generator all read, and none of them can evaluate a value
    // grammar. Either bound resolving to `undefined` (an uncaptured binding,
    // CR 608.2b) is DROPPED rather than treated as 0. Both directions widen,
    // which is the honest failure: dropping `max` restores the CR 107.1c
    // default, and a silent 0 CEILING would instead pin the answer to the
    // floor and look like the card working. Dropping `min` widens downwards to
    // the CR 107.1c floor of zero — weaker than an authored "at least N", but
    // still a legal answer the reading Op can act on, where a silent floor of
    // the card's own choosing would be an invented rule.
    chooseNumber(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        if (playerId === undefined) return; // CR 608.2b — chooser gone, skip
        const req: Parameters<SpellContext["requestNumberChoice"]>[0] = {
            // The binding name doubles as the choiceId, exactly as it does for
            // `mayPay` / `payVariableMana`.
            choiceId: op.bind,
            playerId,
            prompt: op.prompt,
        };
        if (op.min !== undefined) {
            const min = resolveValue(ctx, op.min);
            if (min !== undefined) req.min = Math.max(0, Math.trunc(min));
        }
        if (op.max !== undefined) {
            const max = resolveValue(ctx, op.max);
            if (max !== undefined) req.max = Math.max(0, Math.trunc(max));
        }
        const chosen = ctx.requestNumberChoice(req);
        if (chosen === undefined) return "suspend"; // enqueued — wait
    },
    // A life bidding (issue #15477, Mages' Contest). The controller opens,
    // then the rival and the controller alternate, each answering a `bidding`
    // number-pick whose floor is the high bid: the floor itself lets the bid
    // stand and ends the bidding, a higher answer tops it. Every round is its
    // own choice id (`${bind}#<round>`), so a resumed execution replays the
    // answered rounds and suspends only on the first unanswered one. A top
    // strictly raises the bid and `numberChoiceRange` caps it at
    // `MAX_CHOSEN_NUMBER`, so the loop ends. CR 119.3 — the high bidder then
    // loses life equal to the high bid; `bind` records whether the controller
    // won.
    bidLife(ctx, op) {
        const controllerId = resolvePlayerRef(ctx, "controller");
        if (controllerId === undefined) return; // no controller, nobody bids
        const rivalId = resolvePlayerRef(ctx, op.rival);
        let high = op.openingBid;
        let highBidder = controllerId;
        // A rival who is the controller, or who is gone, cannot top the bid.
        if (rivalId !== undefined && rivalId !== controllerId) {
            let bidder = rivalId;
            for (let round = 1; ; round++) {
                const bid = ctx.requestNumberChoice({
                    choiceId: `${op.bind}#${round}`,
                    playerId: bidder,
                    prompt: `The high bid is ${high} life. Bid more to top it, or bid ${high} to let it stand — the high bidder loses life equal to the high bid.`,
                    min: high,
                    bidding: true,
                });
                if (bid === undefined) return "suspend"; // enqueued — wait
                if (bid <= high) break; // the high bid stands
                high = bid;
                highBidder = bidder;
                bidder = bidder === rivalId ? controllerId : rivalId;
            }
        }
        ctx.loseLife(highBidder, high);
        ctx.noteChoice(op.bind, [
            highBidder === controllerId ? MAYPAY_YES : MAYPAY_NO,
        ]);
    },
    // CR 701.6a — counter the announced target spell. A silent no-op when the
    // target already left the stack (CR 608.2b — the spell does as much as it
    // can). The consequence half of the counter/punisher pattern. `destination`
    // (issue #683) redirects a COUNTERED SPELL to exile/library-top/hand
    // instead of the CR 701.6a graveyard default (No More Lies, Memory Lapse,
    // Remand).
    counter(ctx, op) {
        // Two shapes (issue #3206). An announced slot (CR 601.2c —
        // Counterspell) resolves through `ctx.targets`; an `$event`
        // STACK-OBJECT ref (CR 603.2 — Decree of Silence's trigger, which
        // announces nothing) resolves through the EVENT_FIELD_REGISTRY and is
        // carried as a `"spell"` TargetSelection. The CR 608.2b "already left
        // the stack" skip is deliberately NOT repeated here: `ctx.counter`
        // fizzles silently on a spell no longer on the stack, and it is the
        // single authority for that question — a second lookup here could
        // drift from it.
        const target =
            "target" in op.target
                ? resolveTargetRef(ctx, op.target)
                : resolveStackObjectRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target || target.type !== "spell") return;
        // CR 608.2h — last-known name and controller, read while the spell is
        // still on the stack (nothing can look them up once it is countered).
        if (op.bind && ctx.findController(target) !== undefined)
            bindSnapshot(ctx, op.bind, target);
        const outcome = ctx.counter(target, op.destination);
        // CR 113.7a (issue #2708) — `bindSource` snapshots the PERMANENT whose
        // ability was just countered, so Teferi's Response's "if a permanent's
        // ability is countered this way, destroy that permanent" is a plain
        // `destroy` on `{ ref: "$..." }` rather than a rider inside this Op.
        // The primitive is the authority on both halves of that condition: a
        // "can't be countered" fizzle (CR 113.6g) and a countered SPELL both
        // come back without a source id, and an UNWRITTEN binding already
        // makes every later `ref` skip its own Op — so the oracle's "if" needs
        // no `if` construct.
        if (op.bindSource && outcome.abilitySourcePermanentId) {
            bindSnapshot(ctx, op.bindSource, {
                type: "permanent",
                id: outcome.abilitySourcePermanentId,
            });
        }
    },
    // CR 701.6-adjacent (issue #2605) — move the announced target spell off the
    // stack into a zone of its OWNER's WITHOUT countering it (Reprieve: "return
    // target spell to its owner's hand"). A silent no-op when the target
    // already left the stack (CR 608.2b), exactly like `counter`; unlike
    // `counter` it is not shut out by "can't be countered" (CR 113.6g), which
    // is the whole reason it is a separate Op.
    moveSpellFromStack(ctx, op) {
        const target =
            "target" in op.target
                ? resolveTargetRef(ctx, op.target)
                : resolveSpellSnapshotRef(ctx, op.target);
        if (target && target.type === "spell")
            ctx.moveSpellFromStack(target, op.destination);
    },
    // CR 707.10 + CR 707.10c — the resolving spell copies itself under
    // `player`'s control, then that player is offered new targets for the copy.
    // Skipped (CR 608.2b) when the player does not resolve.
    copyResolvingSpell(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (!playerId) return;
        const copyId = ctx.copyResolvingSpell({ controllerId: playerId });
        if (copyId) ctx.requestCopyRetarget(copyId);
    },
    // CR 707.10 + CR 707.10c — the announced spell is copied under the
    // resolving controller's control; with `newTargets` that player is offered
    // new targets for the copy. Skipped (CR 608.2b) when the target already
    // left the stack.
    copySpell(ctx, op) {
        const target =
            "ref" in op.target
                ? resolveStackObjectRef(ctx, op.target)
                : resolveTargetRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target || target.type !== "spell") return;
        const copyId = ctx.copyStackItem(target.id);
        if (copyId && op.newTargets) ctx.requestCopyRetarget(copyId);
    },
    // CR 115.7a — change the target of the announced spell: raise the
    // `retarget` selection for the effect's controller over the spell's OWN
    // requirement, so only a target legal for it is offered. A silent no-op
    // when the spell already left the stack (CR 608.2b). `chooseNew` raises the
    // CR 115.7d offer over every target instead.
    retarget(ctx, op) {
        const target = resolveTargetRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target || target.type !== "spell") return;
        if (op.chooseNew) ctx.requestChooseNewTargets(target.id);
        else ctx.requestRetarget(target.id);
    },
    // CR 112.2 — the announced spell changes controller where it is, on the
    // stack. Skipped when it already left (CR 608.2b) or the player cannot be
    // resolved.
    gainControlOfSpell(ctx, op) {
        const target = resolveTargetRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target || target.type !== "spell") return;
        const controllerId = resolvePlayerRef(ctx, op.controller);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (controllerId === undefined) return;
        ctx.gainControlOfSpell(target.id, controllerId);
    },
    // if — the `if` structural construct (ADR 0045, issue #806). Evaluates a
    // predefined predicate and runs the matching branch through `runOpList`,
    // passing the SHARED cursor so each branch Op gets its own pre-order
    // position and per-Op checkpoint. A suspending Op inside the branch
    // propagates "suspend" up. The branch taken is recorded before it runs; on
    // resume the whole tree is re-walked, that same branch is descended, and every Op
    // BEFORE the suspending one is skipped by its position — so a
    // side-effecting Op that precedes the suspending Op fires EXACTLY ONCE
    // (completed steps never replay). The predicate is not asked
    // again: the branch may have moved the very card it is about (issue
    // #14401 — a creature revealed off the library, waiting on its as-enters
    // choice).
    if(ctx, op, cursor) {
        const takenKey = `#if:${ctx.getScriptCheckpoint() ?? 0}`;
        const taken = ctx.recallChoice(takenKey)?.[0];
        const holds =
            taken === undefined
                ? evalPredicate(ctx, op.predicate)
                : taken === "then";
        if (taken === undefined)
            ctx.noteChoice(takenKey, [holds ? "then" : "else"]);
        const branch = holds ? op.then : op.else;
        // no-op (CR 608.2c): a step the text makes conditional is not taken.
        if (!branch) return; // predicate false, no else — nothing to do
        return runOpList(ctx, branch, cursor);
    },
    // optionChoice — the modal "choose one" Op (CR 700.2 / 601.2b, issue #849).
    // A thin declarative skin over the single SpellContext primitive
    // `requestOptionChoice`, ONE execution path (ADR 0045). Like `if`/`forEach`
    // it is a structural construct that always re-descends on a re-walk (it is
    // in the `runOpList` skip-exception), because a suspending Op INSIDE the
    // chosen mode must resume through it. Two phases:
    //   1. no mode recorded yet → enqueue the `option-pick` Pending Choice and
    //      SUSPEND (the chooser picks a mode index);
    //   2. mode recorded → read the picked index back and run that mode's body
    //      through the SAME `runOpList` path an `if` branch uses (with the shared
    //      cursor, so a nested `choice`/`mayPay` suspension resumes at its exact
    //      position — CR 608.3).
    // The choice is keyed under this Op's pre-order position (the checkpoint set
    // by `runOpList` right before dispatch IS `resolutionStep`, which
    // `requestOptionChoice` folds into its key), so a constant `choiceId` is
    // unique per Op and stable across replays. A SINGLE-mode Op auto-resolves —
    // it runs the one mode with no prompt (no real choice, Arena-style; CR
    // 700.2 requires at least one mode). Skipped when the chooser is gone (CR
    // 608.2b — `resolvePlayerRef` returns undefined).
    optionChoice(ctx, op, cursor) {
        const playerId = resolvePlayerRef(ctx, op.player ?? "controller");
        if (playerId === undefined) return; // CR 608.2b — chooser gone, skip
        // Each mode's option id is its explicit `id` (a semantic id like "tap")
        // or, when omitted, its position as a string. The chosen id is matched
        // back to the mode by the SAME rule, so a migrated card can preserve
        // the exact option ids its (untouched) per-card test submits.
        const optionId = (mode: EffectMode, i: number): string =>
            mode.id ?? String(i);
        // Auto-resolve the degenerate one-mode case (CR 700.2): a "choose one"
        // with a single option is no decision at all — run it directly.
        const chosen =
            op.modes.length <= 1
                ? optionId(op.modes[0], 0)
                : ctx.requestOptionChoice({
                      playerId,
                      // Fixed choiceId — `requestOptionChoice` folds this Op's
                      // checkpointed position (resolutionStep) into the stored
                      // key, so it is unique per optionChoice Op.
                      choiceId: OPTION_CHOICE_ID,
                      options: op.modes.map((mode, i) => ({
                          id: optionId(mode, i),
                          label: mode.label,
                          color: mode.color,
                          protectionColor: modeProtectionColor(mode),
                          landTypeMode: modeLandType(mode),
                      })),
                      prompt: op.prompt,
                  });
        if (chosen === undefined) return "suspend"; // enqueued — wait
        const mode = op.modes.find((m, i) => optionId(m, i) === chosen);
        if (!mode) {
            unsupportedEffectShape(
                ctx,
                "optionChoice",
                "a recorded option id that matches no mode"
            );
            return;
        }
        return runOpList(ctx, mode.effects, cursor);
    },
    // coinFlip — flip a coin, then run the win / loss branch (CR 705, issue
    // #851). A thin declarative skin over the single SpellContext primitive
    // `requestCoinFlip` (the suspending reveal flip, ADR 0023: a Flip Sequence
    // of one), ONE execution path (ADR 0045). Like `optionChoice` it is a
    // structural construct that always re-descends on a re-walk (it is in the
    // `runOpList` skip-exception),
    // because a suspending Op INSIDE the taken branch must resume through it.
    // Two phases:
    //   1. no bit drawn yet → `requestCoinFlip` draws it ONCE from the seeded
    //      PRNG, enqueues the `random-reveal` Pending Choice and SUSPENDS (the
    //      caller returns undefined);
    //   2. bit persisted → the same call reads it back (no re-roll, CR 608.3)
    //      and returns the boolean; the interpreter runs the matching branch's
    //      `effects` through the SAME `runOpList` path an `if` branch uses (with
    //      the shared cursor, so a nested `choice` / `mayPay` suspension resumes
    //      at its exact position).
    // The flip is keyed under this Op's pre-order position (the checkpoint set by
    // `runOpList` right before dispatch IS `resolutionStep`, which
    // `requestCoinFlip` folds into its `${step}:${choiceId}` key), so a constant
    // `choiceId` is unique per coinFlip Op and stable across replays. `player`
    // defaults to the resolving controller (CR 705.1). Skipped when the flipper
    // is gone (CR 608.2b — `resolvePlayerRef` returns undefined).
    coinFlip(ctx, op, cursor) {
        const playerId = resolvePlayerRef(ctx, op.player ?? "controller");
        if (playerId === undefined) return; // CR 608.2b — flipper gone, skip
        const won = ctx.requestCoinFlip({
            playerId,
            choiceId: COIN_FLIP_ID,
            heads: { consequence: op.win.consequence },
            tails: { consequence: op.loss.consequence },
        });
        if (won === undefined) return "suspend"; // enqueued reveal — wait
        const branch = won ? op.win.effects : op.loss.effects;
        return runOpList(ctx, branch, cursor);
    },
    // coinFlipSeries — CR 705.1–705.2 (issue #3813, ADR 0144; issue #5519): a
    // bounded SERIES of flips whose results are bound as numbers. The loop is
    // this Op's own, never grammar (ADR 0045's constructs stay frozen). It is a
    // thin skin over the Flip Sequence primitive (`requestFlipSequence`, ADR
    // 0023 Amendment I): the whole series is drawn ONCE from the seeded PRNG,
    // persisted, and revealed in ONE suspension, so both seats watch every
    // flip before the consequence reads the bindings. The series ends after
    // `count` flips or — with `untilLoss` — at the first lost flip, whichever
    // comes first (CR 705.2: the flipper wins a flip whose call matches). A
    // `count` that cannot be resolved flips nothing and binds zeros, like one
    // that resolves to 0 — the primitive returns `[]` with no pause.
    //
    // A LEAF, not a construct: it carries no nested Op list, so it is not in
    // runOpList's re-descend exception. It suspends at its own position and
    // re-runs there on resume, reading the stored faces back (no re-roll, CR
    // 608.3); a re-walk after a LATER Op suspends skips it by position, and its
    // bindings are read from the persisted `collectedChoices` `noteChoice`
    // wrote after the ack.
    coinFlipSeries(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player ?? "controller");
        if (playerId === undefined) return; // CR 608.2b — flipper gone, skip
        const cap =
            op.count === undefined
                ? UNCAPPED_FLIP_SERIES_LIMIT
                : Math.max(0, Math.trunc(resolveValue(ctx, op.count) ?? 0));
        const flips = ctx.requestFlipSequence({
            choiceId: COIN_FLIP_SERIES_ID,
            flippers: [playerId],
            stop: op.untilLoss
                ? {
                      kind: "untilLoss",
                      maxRounds: op.count === undefined ? undefined : cap,
                  }
                : { kind: "count", count: cap },
            // The reveal's heading reads "Flip k of up to N" only when the
            // card announced a number.
            announcedLimit: op.count === undefined ? undefined : cap,
            realize: seriesRealizedOutcome,
        });
        if (flips === undefined) return "suspend"; // enqueued reveal — wait
        const wins = flips.filter((flip) => flip.outcome === "win").length;
        if (op.bindFlips !== undefined)
            ctx.noteChoice(op.bindFlips, writeTaggedNumber(flips.length));
        if (op.bindWins !== undefined)
            ctx.noteChoice(op.bindWins, writeTaggedNumber(wins));
        if (op.bindLosses !== undefined)
            ctx.noteChoice(
                op.bindLosses,
                writeTaggedNumber(flips.length - wins)
            );
    },
    // CR 701.21 (issue #807) — sacrifice the permanents a `choice` Op picked.
    // Routes through `SpellContext.sacrifice`: the controller puts each pick
    // into its owner's graveyard; indestructible does not prevent sacrifice
    // (CR 701.21a) and dies-triggers fire as for imperative cards. A pick
    // already gone from the battlefield is a no-op inside the primitive.
    sacrifice(ctx, op) {
        // Single-object form (CR 701.21 — "sacrifice that/this creature",
        // Kjeldoran Elite Guard, Phantasmal Mount): resolve one announced
        // target / snapshot-bound permanent through the object-ref path, which
        // re-checks battlefield presence (CR 608.2b — a permanent already gone
        // is skipped here, before the primitive).
        if (op.target !== undefined) {
            const target = resolveObjectRef(ctx, op.target);
            // no-op (CR 608.2b): the object is gone or no longer legal.
            if (!target) return;
            // CR 608.2h — snapshot BEFORE the zone change, so "that creature's
            // power" survives the move to the graveyard (issue: Minsc & Boo).
            if (op.bind) bindSnapshot(ctx, op.bind, target);
            ctx.sacrifice(target.id);
            return;
        }
        // Picks form (CR 701.21 — the "each player sacrifices …" forEach
        // pattern): sacrifice every permanent a `choice` Op picked.
        if (op.permanents === undefined) {
            unsupportedEffectShape(
                ctx,
                "sacrifice",
                "neither a target nor a permanents binding"
            );
            return;
        }
        const ids = resolvePicks(ctx, op.permanents);
        if (!ids) return; // binding never captured — CR 608.2b, skip
        // CR 608.2h — snapshot the FIRST pick before any of them leaves the
        // battlefield ("sacrifice A creature. … that creature's power").
        if (op.bind && ids.length > 0) {
            bindSnapshot(ctx, op.bind, { type: "permanent", id: ids[0] });
        }
        for (let i = 0; i < ids.length; i++) {
            const id = ids[i];
            ctx.sacrifice(id);
        }
    },
    // CR 701.21a + CR 608.2b + CR 400.7 (issue #7206) — Goblin Welder's
    // "If both targets are still legal as this ability resolves, that player
    // simultaneously sacrifices the artifact and returns the artifact card to
    // the battlefield." ALL-OR-NOTHING: a slot the legality gate blanked
    // (`ctx.targets[n]` undefined, or no longer the right kind of object)
    // skips BOTH halves. Re-checks presence in the zone each slot was
    // targeted in before touching either (the resolution-time legality gate
    // blanks a slot whose object left its zone), so neither half can run
    // alone. Both moves happen inside this one executor — no SBA, priority or
    // trigger resolution between them — so the swap's leave/enter triggers are
    // put on the stack together (CR 603.3b).
    sacrificeAndReturn(ctx, op) {
        const sac = resolveObjectRef(ctx, op.sacrificed);
        const ret = resolveObjectRef(ctx, op.returned);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (sac?.type !== "permanent") return;
        if (ret?.type !== "graveyard-card" || ret.playerId === undefined) {
            // no-op (CR 101.3): nothing it names resolves, so it is ignored.
            return;
        }
        ctx.sacrifice(sac.id);
        ctx.returnCardSetToBattlefield([
            { playerId: ret.playerId, cardInstanceId: ret.id },
        ]);
    },
    // CR 603.7 (ADR 0048) — grant a delayed triggered ability. Resolve each
    // `capture` value to ONE serializable string NOW (scheduling time),
    // persist it with the inline body on the DelayedTriggerInstance, and let
    // `runDelayedTriggerBody` re-bind the payload as the body's initial
    // binding environment when the trigger fires. A thin skin over
    // `SpellContext.scheduleDelayedTrigger` (one execution path, ADR 0045).
    delayedTrigger(ctx, op) {
        const payload: Record<string, string | string[]> = {};
        // Set when a SCALAR capture (ref/target, never a literal string or a
        // list `select`) fails to resolve — see the guard below the loop.
        let unresolvedScalarCapture = false;
        const entries2 = Object.entries(op.capture ?? {});
        for (let i = 0; i < entries2.length; i++) {
            const [name, source] = entries2[i];
            // Persisted payload keys must NOT start with '$': Convex reserves
            // that sigil for object field names and rejects the whole DB write
            // ("Field name $guard starts with a '$', which is reserved"). A
            // binding name is validated `$`-prefixed (isBindingName), so strip
            // the sigil on store; `runDelayedTriggerBody` re-adds it when it
            // re-binds the payload at fire time.
            const key = name.slice(1);
            // LIST-valued capture (ADR 0049, issue #866): resolve N ids at
            // scheduling (cast) time and freeze them into the payload as a
            // `string[]` list binding. An empty list stays OUT of the payload
            // (like an unresolvable scalar) — the body's forEach then iterates
            // nothing (CR 608.2b), same as a captured-but-since-emptied list.
            // NOT treated as "unresolved" below: the selector (e.g.
            // `combatPartners`) ran against LIVE state and legitimately
            // computed zero members (Venomous Breath vs. an unblocked
            // target) — a real trigger whose body correctly does nothing,
            // not a trigger whose referent was never created.
            if (typeof source === "object" && "select" in source) {
                const list = resolveCaptureListSource(ctx, source.select);
                if (list.length > 0) payload[key] = list;
                continue;
            }
            const value = resolveCaptureSource(ctx, source);
            // An unresolvable capture (target slot gone, binding never made)
            // stays OUT of the payload: the body binding is uncaptured and
            // Ops reading it skip at fire time (CR 608.2b).
            if (value !== undefined) {
                payload[key] = value;
            } else {
                // `resolveCaptureSource` only returns undefined for a
                // ref/target source — a literal string always resolves, so
                // reaching here means this was a bare `$x` (or `.controller`)
                // binding that an EARLIER Op in this same script was
                // supposed to `bind`, and didn't (Shallow Grave: `moveZone`
                // found no creature in the graveyard, so `$revived` was
                // never bound; issue #2490). Flag it — see the guard below.
                // Exempt: a capture the body reads ONLY as a nested delayed
                // trigger's `watch` — its absence cancels that watch alone
                // (CR 603.7a), never the body's other effects.
                if (!readOnlyAsNestedWatch(op.effects, name))
                    unresolvedScalarCapture = true;
            }
        }
        // CR 603.7a / 608.2b — a delayed triggered ability whose only reason
        // to exist is to act on an object THIS SAME SCRIPT was supposed to
        // establish (via an earlier `bind`) must not be scheduled if that
        // object was never established: every body Op reading the failed
        // capture will find it uncaptured and skip, so the "trigger" would
        // fire and do nothing, forever (issue #2490 — Shallow Grave cast
        // into a creature-less graveyard still scheduled "exile it", which
        // then always exiled nothing). This is the missing third member of
        // the family below it (unresolved `targetPlayer`, unresolved
        // `watch`): a capture is required context exactly like those two,
        // and CR 603.7a's own example ("the creature in question leaves the
        // battlefield before the spell... resolves. In this case, the
        // delayed ability never triggers") is this same shape — the
        // referent was never there for the ability to act on. Does NOT fire
        // on a legitimately-empty LIST capture (handled above, before this
        // point is reached) — that selector resolved fine, it just found
        // nothing live, which is a meaningful outcome the scheduled body is
        // correct to encode (Venomous Breath with an unblocked target).
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (unresolvedScalarCapture) return;
        const targetPlayerId =
            op.targetPlayer !== undefined
                ? resolvePlayerRef(ctx, op.targetPlayer)
                : undefined;
        // A player-scoped timing (next-draw-step / next-main-phase, CR
        // 504/505) whose player cannot be resolved would never fire correctly
        // scoped — skip scheduling entirely (CR 608.2b).
        if (op.targetPlayer !== undefined && targetPlayerId === undefined) {
            // no-op (CR 101.3): nothing it names resolves, so it is ignored.
            return;
        }
        // Instance-scoped watch (CR 603.7a / 603.10 / 509.1h, issues #731 /
        // #1470): resolve the watched permanent to an id NOW (scheduling time
        // — it is still on the battlefield). A watch that cannot be resolved
        // (the object already left) would never fire — skip scheduling
        // entirely (CR 608.2b). Every instance-scoped timing resolves the
        // watch identically; they diverge only in the firing event
        // (PERMANENT_LEFT vs CREATURE_DIED vs ATTACKER_UNBLOCKED, triggers.ts)
        // and the CLEANUP purge (phases.ts).
        let watchInstanceId: string | undefined;
        if (
            op.timing === "leaves-battlefield" ||
            op.timing === "leaves-battlefield-indefinite" ||
            op.timing === "control-lost" ||
            op.timing === "dies" ||
            op.timing === "attacks-unblocked" ||
            op.timing === "becomes-blocked-by" ||
            op.timing === "this-turn-watched-creature-deals-combat-damage" ||
            op.timing === "this-turn-watched-creature-attacks-monarch"
        ) {
            const watched =
                op.watch !== undefined
                    ? resolveObjectRef(ctx, op.watch)
                    : undefined;
            // no-op (CR 608.2b): the object is gone or no longer legal.
            if (!watched) return;
            watchInstanceId = watched.id;
        }
        ctx.scheduleDelayedTrigger(
            ctx.sourceCardId,
            INLINE_DELAYED_TRIGGER_ID,
            op.timing,
            payload,
            targetPlayerId,
            {
                oracleText: op.oracleText,
                effects: op.effects,
                targetRequirement: op.targetRequirement,
                head: op.head,
            },
            watchInstanceId,
            op.blockerColors
        );
    },
    // CR 603.12 — create a REFLEXIVE triggered ability from inside this
    // resolving effect ("Sacrifice a creature. When you do, …"). Nothing is
    // scheduled: the ability is queued now and the next trigger drain puts it
    // on the stack above this object (CR 603.3b APNAP with the other triggers
    // that became waiting during this same resolution), announcing its own
    // targets there (CR 603.3d). A thin skin over the single
    // `SpellContext.pushReflexiveTrigger` primitive (one execution path,
    // ADR 0045).
    reflexiveTrigger(ctx, op) {
        const payload: Record<string, string | string[]> = {};
        const entries2 = Object.entries(op.capture ?? {});
        for (let i = 0; i < entries2.length; i++) {
            const [name, source] = entries2[i];
            // Same '$'-stripping contract as `delayedTrigger` (Convex rejects
            // a field name starting with '$'); `runDelayedTriggerBody` re-adds
            // the sigil when it re-binds the payload.
            const key = name.slice(1);
            const value = resolveReflexiveCaptureSource(ctx, source);
            // An unresolvable capture stays OUT of the payload: the body
            // binding is uncaptured and Ops reading it skip (CR 608.2b).
            if (value !== undefined) payload[key] = value;
        }
        let requirement = op.targetRequirement;
        if (
            requirement !== undefined &&
            op.targetManaValueAtMost !== undefined
        ) {
            const max = resolveValue(ctx, op.targetManaValueAtMost);
            // no-op (CR 101.3): a ceiling nothing defines admits no target.
            if (max === undefined) return;
            requirement = {
                ...requirement,
                mvFilter: { ...requirement.mvFilter, max },
            };
        }
        ctx.pushReflexiveTrigger(
            ctx.sourceCardId,
            op.oracleText,
            op.effects,
            payload,
            requirement
        );
    },
    // forEach — the fourth structural construct (ADR 0045, issue #807).
    // Iterates the body over a frozen, declaratively-selected set through
    // `execForEach`, threading the SHARED cursor so each body Op — in each
    // iteration — gets its own pre-order position and per-Op checkpoint. A
    // suspending Op inside a body iteration propagates "suspend" up; on resume
    // the whole tree is re-walked, forEach re-selects nothing (the set is
    // persisted), re-iterates, and every Op before the checkpointed position
    // is skipped — so a side-effecting body Op fires EXACTLY ONCE per
    // iteration (CR 608.3). Like `if`, forEach holds no position of its own:
    // it always re-descends on a re-walk.
    forEach(ctx, op, cursor) {
        // Captured BEFORE the body runs: the body's `runOpList` overwrites
        // the checkpoint per Op.
        const pos = ctx.getScriptCheckpoint() ?? 0;
        const outcome = execForEach(ctx, op, cursor);
        // Issue #2608 — every iteration has run: the body's picks bindings
        // are now readable past the construct as one set (`readIteratedPicks`).
        // The marker holds the body's LAST position, written once: a reader
        // at or before it (inside the body, on any re-walk) never falls back.
        if (
            outcome !== "suspend" &&
            ctx.recallChoice(forEachDoneKey(pos)) === undefined
        ) {
            const end = ctx.getScriptCheckpoint() ?? pos;
            ctx.noteChoice(forEachDoneKey(pos), [String(end)]);
        }
        return outcome;
    },
    // CR 104.2a — an alternate win condition set by a resolving spell/ability
    // (issue #1066, Coalition Victory). A thin declarative skin over
    // `SpellContext.winGame`, ONE execution path (ADR 0045): sets
    // `state.gameOver` through the SAME seam State-Based Actions use, so a
    // later SBA sweep sees the game already decided and short-circuits.
    // Skipped when the player cannot be resolved (CR 608.2b); `winGame`'s own
    // guard is a no-op if the game already ended.
    winGame(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (playerId === undefined) return;
        ctx.winGame(playerId);
    },
    // CR 104.3e — "an effect may state that a player loses the game": a thin
    // skin over `SpellContext.loseGame`, the same `state.gameOver` seam.
    // Skipped when the player cannot be resolved (CR 608.2b).
    loseGame(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (playerId === undefined) return;
        ctx.loseGame(playerId);
    },
    // CR-generic "separate into two piles, another player chooses one" cycle
    // (ADR 0053, pile division, issue #1067). Two sequential suspend points
    // within ONE Op execution — mirrors the multi-`requestChoice`-in-a-loop
    // pattern `resolve()` cards already use (Camouflage's per-pile picks) but
    // as a reusable declarative Op: step 1 (`divide-piles`) reuses the
    // existing zone-pick `requestChoice` shape for the divider's partition
    // (the submission is pile A; the object-set remainder is pile B); step 2
    // (`pick-pile`) is `requestPickPile` for the chooser over the completed
    // piles. Once both resolve, `chosenBind`/`otherBind` are bound to the two
    // pile id lists (a LIST binding, ADR 0049's family) and `chosenEffect` /
    // `otherEffect` run in sequence through the SAME shared cursor, so a
    // (currently unused) suspending Op inside either would resume correctly.
    divideIntoPiles(ctx, op, cursor) {
        const dividerId = resolvePlayerRef(ctx, op.divider);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (dividerId === undefined) return;
        const chooserId = resolvePlayerRef(ctx, op.chooser);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (chooserId === undefined) return;
        const resolved = resolvePileObjectSet(ctx, op.objects);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (!resolved) return;
        const { ids, zone, zoneOwnerId, filter } = resolved;
        if (ids.length === 0) return; // CR 608.2b — nothing to divide.

        const pileA = ctx.requestChoice({
            playerId: dividerId,
            choiceId: `${op.chosenBind}:divide`,
            kind: "divide-piles",
            zone,
            zoneOwnerId,
            ...(filter ? { filter } : {}),
            candidateIds: ids,
            count: { min: 0, max: ids.length },
            prompt: op.dividePrompt,
        });
        if (pileA === undefined) return "suspend"; // enqueued — wait

        const pileASet = new Set(pileA);
        const pileB = ids.filter((id) => !pileASet.has(id));

        const picked = ctx.requestPickPile({
            playerId: chooserId,
            choiceId: `${op.chosenBind}:pick`,
            pileA,
            pileB,
            prompt: op.pickPrompt,
        });
        if (picked === undefined) return "suspend"; // enqueued — wait

        const chosenIds = picked === "A" ? pileA : pileB;
        const otherIds = picked === "A" ? pileB : pileA;
        ctx.noteChoice(op.chosenBind, chosenIds);
        ctx.noteChoice(op.otherBind, otherIds);

        const chosenOutcome = runOpList(ctx, op.chosenEffect, cursor);
        if (chosenOutcome === "suspend") return "suspend";
        return runOpList(ctx, op.otherEffect, cursor);
    },
    // CR 508.1a / 509.1a / 509.1b — grant a turn-scoped combat restriction. A
    // thin declarative skin over `SpellContext.setCantAttackThisTurn` /
    // `setCantBlockThisTurn` / `setCantBeBlockedThisTurn`, one execution path
    // (ADR 0045). Skipped when the referenced permanent is gone (CR 608.2b —
    // the effect does as much as it can).
    restrictCombat(ctx, op) {
        // CR 508.1c (issue #2002) — the GAME-scoped "cant-attack-all" mode has
        // no target: it sets the global flag directly, covering creatures
        // that enter the battlefield later, for the turn or this combat.
        if (op.restriction === "cant-attack-all") {
            ctx.setAllCreaturesCantAttack(op.scope);
            return;
        }
        // CR 509.1b / 611.2c — its blocking twin (Chaos), same global shape.
        if (op.restriction === "cant-block-all") {
            ctx.setAllCreaturesCantBlockThisTurn();
            return;
        }
        const target = resolveObjectRef(ctx, op.target);
        // no-op (CR 608.2b): the object is gone or no longer legal.
        if (!target) return;
        // CR 509.1c (issue #3713) — "target creature blocks <attacker> this
        // turn if able": the blocker is `target`, the named attacker `attacker`.
        if (op.restriction === "must-block") {
            const attacker = resolveObjectRef(ctx, op.attacker);
            // no-op (CR 608.2b): the object is gone or no longer legal.
            if (!attacker) return;
            ctx.setMustBlockAttacker(target, attacker, op.scope);
            return;
        }
        if (op.restriction === "cant-attack") {
            ctx.setCantAttackThisTurn(target);
        } else if (op.restriction === "cant-block") {
            ctx.setCantBlockThisTurn(target);
        } else if (op.exceptBy) {
            // CR 509.1b (issue #8168) — "… except by <filter>". A filter whose
            // ref resolved to nothing admits no blocker, so the grant is the
            // plain unblockable one, never a silently open filter.
            const filter = toPermanentFilter(ctx, op.exceptBy);
            if (filter === UNMATCHABLE_FILTER || filter === undefined) {
                ctx.setCantBeBlockedThisTurn(target);
            } else {
                ctx.setCantBeBlockedExceptByThisTurn(target, filter);
            }
        } else {
            ctx.setCantBeBlockedThisTurn(target);
        }
    },
    // CR 508.1c (issue #1283) — Island Sanctuary's player-scoped "can't be
    // attacked except by flying/islandwalk creatures" protection. A thin
    // declarative skin over the single SpellContext primitive
    // `restrictAttackers`, one execution path (ADR 0045). Skipped
    // when the player cannot be resolved (CR 608.2b).
    restrictAttackers(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (playerId === undefined) return;
        ctx.restrictAttackers(playerId);
    },
    // CR 702.16b/e/i (issue #674) — "you gain protection from everything until
    // your next turn" (The One Ring). A thin declarative skin over the single
    // SpellContext primitive `setPlayerProtectionFromEverything`, one
    // execution path (ADR 0045). Skipped when the player cannot be resolved
    // (CR 608.2b).
    setProtectionFromEverything(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (playerId === undefined) return;
        ctx.setPlayerProtectionFromEverything(playerId);
    },
    // CR 611.2a — "You gain hexproof until end of turn". A thin declarative
    // skin over the single SpellContext primitive
    // `grantPlayerKeywordUntilEndOfTurn`, one execution path (ADR 0045).
    // Skipped when the player cannot be resolved (CR 608.2b).
    grantPlayerKeyword(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (playerId === undefined) return;
        ctx.grantPlayerKeywordUntilEndOfTurn(playerId, op.keyword);
    },
    // CR 611.2c / 101.2 — "Spells you control can't be countered this turn".
    // A thin declarative skin over the single SpellContext primitive
    // `grantSpellCounterImmunityThisTurn`, one execution path (ADR 0045).
    // Skipped when the player cannot be resolved (CR 608.2b).
    grantSpellCounterImmunity(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        // no-op (CR 101.3): nothing it names resolves, so it is ignored.
        if (playerId === undefined) return;
        ctx.grantSpellCounterImmunityThisTurn(playerId, op.next === true);
    },
    // CR 119.4 / 121.1 (issue #1283) — a single ranged 0..N pick over the
    // resolved player's "drawn this turn" hand cards: each NOT selected costs
    // `costPerKept` life (CR 119.4 floor clamp), each selected goes to the
    // library top via the SAME "hand → library-top" primitive `putBack` uses.
    // Sylvan Library's own "choose two ... pay 4 life or put on top" is
    // collapsed into ONE ranged pick per its own card comment (reachable
    // outcomes are identical). A thin declarative composition over EXISTING
    // SpellContext primitives — no new primitive (ADR 0045 "generalize, don't
    // add"): getDrawnThisTurnIds / getHandIds / getLife / requestChoice /
    // moveHandCardToLibraryTop / loseLife. SUSPENDS like `choice` / `putBack`
    // (a fixed choiceId, unique per Op position — mirrors `putBack`'s
    // "put-back").
    rangedTopdeck(ctx, op) {
        const playerId = resolvePlayerRef(ctx, op.player);
        if (playerId === undefined) return; // CR 608.2b — player gone, skip
        const max = resolveValue(ctx, op.max);
        // no-op (CR 107.1b): no positive amount to act with.
        if (max === undefined || max <= 0) return;
        const costPerKept = resolveValue(ctx, op.costPerKept) ?? 0;
        const hand = new Set(ctx.getHandIds(playerId));
        const pool = ctx
            .getDrawnThisTurnIds(playerId)
            .filter((id) => hand.has(id));
        const n = Math.min(max, pool.length);
        if (n === 0) return; // nothing eligible — CR 608.2b
        // CR 119.4 — a player can't pay life they don't have, so at least
        // n - floor(life / costPerKept) of the pool must be topdecked.
        const keepCap =
            costPerKept > 0
                ? Math.floor(ctx.getLife(playerId) / costPerKept)
                : n;
        const minTopdeck = Math.max(0, n - keepCap);
        const picks = ctx.requestChoice({
            playerId,
            choiceId: "ranged-topdeck",
            kind: "choose-hand-card",
            zone: "hand",
            candidateIds: pool,
            count: { min: minTopdeck, max: n },
            putOnTop: true,
            prompt:
                op.prompt ??
                `Choose up to ${n} card(s) drawn this turn to put on top of your library; pay ${costPerKept} life for each you keep.`,
        });
        if (picks === undefined) return "suspend"; // enqueued — wait
        const topdeck = picks.filter((id) => hand.has(id));
        for (let i = 0; i < topdeck.length; i++) {
            const id = topdeck[i];
            ctx.moveHandCardToLibraryTop(playerId, id);
        }
        const kept = n - topdeck.length;
        if (kept > 0 && costPerKept > 0) {
            ctx.loseLife(playerId, costPerKept * kept);
        }
    },
};

/** CR 713.8c (ADR 0161) — the Ops that ACT on an object an Effect Script
 *  found through a reference (`resolveObjectRef`), each with how a split
 *  melded permanent's second card reaches it:
 *
 *  - `"expands"` — the Op can act on a card outside the battlefield, so the
 *    effect that finds "the new object a melded permanent becomes" finds BOTH
 *    cards and acts on each (Flickerwisp's return, Mimic Vat's exile). The
 *    executor is wrapped by {@link withMeldGroup}.
 *  - a reason string — why the second card can never be in reach: the Op
 *    acts only on a battlefield permanent (where a melded permanent is ONE
 *    object, CR 701.42a), or on something that is not an object at all.
 *
 *  The domain is CENSUSED, not trusted: `meldGroupExpansion.test.ts` derives
 *  the set of executors that call `resolveObjectRef` from `OP_EXECUTORS` and
 *  reds when it differs from these keys, so a new object-acting Op cannot
 *  land unadjudicated. */
const BATTLEFIELD_ONLY =
    "acts on a battlefield permanent only, where a melded permanent is ONE object (CR 701.42a)";
const COPIES_ONE_OBJECT =
    "copies one object's copiable values (CR 707.2), an action upon no card";

export const MELD_GROUP_DISPOSITION: Readonly<
    Partial<Record<EffectOp["op"], "expands" | string>>
> = {
    moveZone: "expands",
    exile: "expands",
    // Copying reads the copiable values of ONE object (CR 707.2); it takes no
    // action upon the cards, so CR 713.8c's "same actions … upon each" has
    // nothing to repeat.
    becomeCopy: COPIES_ONE_OBJECT,
    createTokenCopy: COPIES_ONE_OBJECT,
    // Only CAPTURES the reference; the body's own Ops act — and expand — when
    // the delayed trigger fires (Flickerwisp's return).
    delayedTrigger:
        "captures the reference only; the delayed body's own Ops act and expand",
    airbend:
        "exiles the object through the move that takes both cards, then grants each itself (CR 713.8e)",
    addCardType: BATTLEFIELD_ONLY,
    addTextChange: BATTLEFIELD_ONLY,
    addSubtype: BATTLEFIELD_ONLY,
    animate: BATTLEFIELD_ONLY,
    attach: BATTLEFIELD_ONLY,
    becomePrepared: BATTLEFIELD_ONLY,
    becomeSaddled: BATTLEFIELD_ONLY,
    becomeSolved: BATTLEFIELD_ONLY,
    counters: BATTLEFIELD_ONLY,
    // `attachTo`, the host an Aura token enters attached to (CR 303.4i).
    createToken: BATTLEFIELD_ONLY,
    destroy: BATTLEFIELD_ONLY,
    exileAndReturnTransformed: BATTLEFIELD_ONLY,
    exileOnDeath: BATTLEFIELD_ONLY,
    exileOnLeave: BATTLEFIELD_ONLY,
    // Acts on a battlefield host; its own RETURN leg brings a melded host's
    // two cards back (`ExileReturnBundle.meldPartners`, `gre/state.ts`).
    exileWithAttachments: BATTLEFIELD_ONLY,
    explore: BATTLEFIELD_ONLY,
    fight: BATTLEFIELD_ONLY,
    gainControl: BATTLEFIELD_ONLY,
    grantAbility: BATTLEFIELD_ONLY,
    lockDamage: BATTLEFIELD_ONLY,
    loseAbility: BATTLEFIELD_ONLY,
    loseAllAbilities: BATTLEFIELD_ONLY,
    markAssignsNoCombatDamage: BATTLEFIELD_ONLY,
    monstrosity: BATTLEFIELD_ONLY,
    // A departed source is read as last-known counters, never acted on: both
    // live objects are battlefield permanents (issue #11428).
    moveCounters: BATTLEFIELD_ONLY,
    // Names a card (no object); `recordOnSource` writes only the source
    // permanent still on the battlefield.
    nameCard: BATTLEFIELD_ONLY,
    phaseOut: BATTLEFIELD_ONLY,
    preventDamage: BATTLEFIELD_ONLY,
    preventRegeneration: BATTLEFIELD_ONLY,
    pump: BATTLEFIELD_ONLY,
    regenerate: BATTLEFIELD_ONLY,
    removeAnyCounter: BATTLEFIELD_ONLY,
    restrictCombat: BATTLEFIELD_ONLY,
    returnToHandAtNextUntap: BATTLEFIELD_ONLY,
    sacrifice: BATTLEFIELD_ONLY,
    // Both halves are ANNOUNCED target slots (the validator admits no other
    // selector): a battlefield permanent, where a melded permanent is ONE
    // object (CR 701.42a), and the single graveyard card the player chose —
    // never a reference an earlier effect found, so there is no second card
    // for CR 713.8c to reach.
    sacrificeAndReturn:
        "acts on two announced target slots only, never on an object an earlier effect found",
    setBasePT: BATTLEFIELD_ONLY,
    setCardTypes: BATTLEFIELD_ONLY,
    setColor: BATTLEFIELD_ONLY,
    setLevel: BATTLEFIELD_ONLY,
    setSubtype: BATTLEFIELD_ONLY,
    skipNextUntap: BATTLEFIELD_ONLY,
    tapUntap: BATTLEFIELD_ONLY,
    transform: BATTLEFIELD_ONLY,
    unlockHalf: BATTLEFIELD_ONLY,
    lockHalf: BATTLEFIELD_ONLY,
};

/** Wraps an object-acting executor so it acts on every card of the meld
 *  group its reference finds (CR 713.8c): the group is read BEFORE the
 *  first action (which moves the found card, making the next lookup
 *  stale), then the SAME Op runs once more per partner card through a
 *  scratch binding — "the same actions are taken upon each of them". The
 *  finding stays ONE reference and the Op's own `bind` captures the first
 *  card only, so nothing asks its question twice (CR 713.8c's Mimic Vat
 *  example: one choice, both cards). A target slot never expands: a
 *  target is chosen, never "found" as the new object. An action that
 *  suspends for a choice is not repeated. */
function withMeldGroup<K extends EffectOp["op"]>(
    exec: (ctx: SpellContext, op: OpOf<K>, cursor: Cursor) => OpOutcome
): (ctx: SpellContext, op: OpOf<K>, cursor: Cursor) => OpOutcome {
    const wrapped = (ctx: SpellContext, op: OpOf<K>, cursor: Cursor) => {
        const ref = (op as { target?: EffectObjectSelector }).target;
        // A `forEach` member is found one card at a time by the sweep, never
        // as "the new object a melded permanent becomes": it does not expand
        // (each card is its own member, so expanding would act twice).
        const found =
            ref !== undefined && "ref" in ref && ref.ref !== EACH_BINDING
                ? resolveObjectRef(ctx, ref)
                : undefined;
        const partners =
            found && found.type !== "permanent"
                ? ctx.meldGroupPartners(found.id)
                : [];
        const outcome = exec(ctx, op, cursor);
        if (outcome === "suspend" || partners.length === 0) return outcome;
        // The partner is handed to the executor as a RESOLVED selection (the
        // scratch ref short-circuits `resolveObjectRef`), so it is acted on in
        // whatever zone it lies — never re-found through a binding, whose
        // fallback does not search every zone.
        const forced = new Map<string, TargetSelection>();
        MELD_PARTNER_SELECTIONS.set(ctx, forced);
        try {
            for (let i = 0; i < partners.length; i++) {
                const partner = partners[i];
                const scratch = `$meldGroup${i}`;
                bindSnapshot(ctx, scratch, partner);
                forced.set(scratch, partner);
                const again = { ...op, target: { ref: scratch } } as OpOf<K>;
                delete (again as { bind?: string }).bind;
                if (exec(ctx, again, cursor) === "suspend") return "suspend";
            }
        } finally {
            MELD_PARTNER_SELECTIONS.delete(ctx);
        }
        return outcome;
    };
    return Object.assign(wrapped, { [MELD_GROUP_WRAPPED]: exec });
}

/** The partner selections a {@link withMeldGroup} re-run is acting on, by
 *  scratch ref, for the duration of that re-run only. */
const MELD_PARTNER_SELECTIONS = new WeakMap<
    SpellContext,
    Map<string, TargetSelection>
>();

/** Marks a {@link withMeldGroup} executor and keeps the original, whose
 *  source the census test reads. */
export const MELD_GROUP_WRAPPED = Symbol("meldGroupWrapped");

const entries2 = Object.entries(MELD_GROUP_DISPOSITION);
for (let j = 0; j < entries2.length; j++) {
    const [op, disposition] = entries2[j];
    if (disposition !== "expands") continue;
    const table = OP_EXECUTORS as unknown as Record<
        string,
        (
            ctx: SpellContext,
            op: OpOf<EffectOp["op"]>,
            cursor: Cursor
        ) => OpOutcome
    >;
    table[op] = withMeldGroup(table[op]);
}

// CR 601.2b / 701.9 (issue #1945) — per-category choice from an
// ALREADY-VISIBLE set (the chooser's own hand or battlefield), reusing
// `revealAndCategorize`'s bipartite-matching core but decoupled from its
// library-look framing: no reveal/peek here, and the picked/unpicked
// halves get OPPOSITE actions per card (`onPicked`/`sweep`) rather than
// the fixed kept→hand/rest→bottom polarity. See the Op's own doc comment
// (`cards/types.ts`) and the mechanicsRegistry note for the full design.
//
// It also runs the OTHER of `categorizedPick.ts`'s two legality rules —
// the COVER rule, not `revealAndCategorize`'s injective one. Each
// category NOMINATES a member and one member may answer several
// categories at once (Gatherer, Planar Overlay: "a dual land could be
// chosen as two of your land types"; a WU gold card may be the card
// chosen for both white and blue). So `count.min` is the size of the
// SMALLEST covering set, never the maximum matching — pinning it to the
// matching would force a Plains+Tundra player to return TWO lands where
// the rules let them nominate the Tundra twice and return one.
function execChooseCategorized(
    ctx: SpellContext,
    op: Extract<EffectOp, { op: "chooseCategorized" }>,
    phase: CategorizedPhase
): OpOutcome {
    const playerId = resolvePlayerRef(ctx, op.player);
    if (playerId === undefined) return; // CR 608.2b — chooser gone, skip
    const categories = op.categories.map((category) => ({
        label: category.label,
        cardIds:
            op.zone === "hand"
                ? ctx
                      .getHandCards(playerId)
                      .filter((c) => matchesCardFilter(ctx, c, category.filter))
                      .map((c) => c.id)
                : battlefieldIdsFor(ctx, playerId, category.filter),
    }));
    const eligible = categorizedEligibleIds(categories);
    const keep = maxCategorizedPicks(categories);
    const applyOnPicked = (picks: readonly string[]) => {
        if (op.onPicked !== "returnToHand") return; // "keep" — no move
        for (let i = 0; i < picks.length; i++) {
            const id = picks[i];
            ctx.returnToHand({ type: "permanent", id });
        }
    };
    const applySweep = (picked: ReadonlySet<string>) => {
        if (!op.sweep) return;
        const sweepFilter = op.sweep.filter;
        if (op.sweep.action === "sacrifice") {
            // CR 701.21a (issue #3712) — "then sacrifices the rest": every
            // non-picked permanent the chooser CONTROLS that the sweep filter
            // admits, through the ordinary sacrifice primitive (never a raw
            // zone move — sacrifice is not destruction, and its own
            // bookkeeping stays in one place).
            const rest = battlefieldIdsFor(ctx, playerId, sweepFilter).filter(
                (id) => !picked.has(id)
            );
            for (let i = 0; i < rest.length; i++) {
                const id = rest[i];
                ctx.sacrifice(id);
            }
            return;
        }
        const rest = ctx
            .getHandCards(playerId)
            .filter((c) => !picked.has(c.id))
            .filter(
                (c) =>
                    sweepFilter === undefined ||
                    matchesCardFilter(ctx, c, sweepFilter)
            );
        for (let i = 0; i < rest.length; i++) {
            const c = rest[i];
            ctx.discardCard(playerId, c.id);
        }
    };
    // CR 101.4 (issue #3712) — under `forEach { set: "players", simultaneous }`
    // the Op runs twice per player: the "choose" pass freezes the answer under
    // an iteration-scoped binding and applies nothing; the "apply" pass reads
    // it back and acts, after EVERY player has chosen. Outside that construct
    // ("both") the pick is applied the moment it is made.
    if (phase === "apply") {
        const frozen = ctx.recallChoice(CATEGORIZED_PICKS_BINDING);
        if (frozen === undefined) return; // pass 1 never answered — skip
        applyOnPicked(frozen);
        applySweep(new Set(frozen));
        return;
    }
    const commit = (picks: readonly string[]): undefined => {
        if (phase === "choose") {
            ctx.noteChoice(CATEGORIZED_PICKS_BINDING, picks.slice());
            return undefined;
        }
        applyOnPicked(picks);
        applySweep(new Set(picks));
        return undefined;
    };
    // CR 608.2b — nothing is legally pickable in ANY category (no card of
    // that colour, no land of that basic type at all): a mandatory choice
    // with zero real options auto-resolves straight to the sweep instead
    // of prompting a picker with nothing clickable (the Arena zero-branch
    // default, mirroring `revealAndCategorize`'s own `keep === 0` skip).
    if (keep === 0) return commit([]);
    // issue #1945 — a FORCED-but-nonzero answer: every category names at
    // most one candidate, so each non-empty category's nomination is
    // already determined (a lone dual land answers both its types) and
    // there is nothing for the player to decide. Auto-apply it rather
    // than raising a picker whose only possible answer is already known
    // (project convention: never prompt for a non-decision) — a genuine
    // ADDITION over `revealAndCategorize`, which has no such case.
    if (op.optional !== true) {
        const forced = forcedCategorizedCover(categories);
        if (forced !== undefined) return commit(forced);
    }
    const picks = ctx.requestChoice({
        playerId,
        // Fixed choiceId, unique per Op position (the pipeline keys on
        // `step:choiceId` and `step` IS this Op's checkpointed position —
        // a `forEach { set: "players" }` wrapper gives each iteration its
        // own position, so the SAME literal id never collides across
        // players, mirroring `revealAndCategorize`'s own fixed id).
        choiceId: "choose-categorized",
        kind: "choose-categorized",
        zone: op.zone,
        candidateIds: eligible,
        categories,
        // Mandatory by default ("chooses", not "may choose"). The FLOOR
        // is the smallest covering set, not the maximum matching: a
        // member answering several categories at once (a dual land, a
        // gold card) legitimately shrinks the answer, and demanding the
        // matching would force a larger pick than the rules allow (CR
        // 608.2b). The CEILING stays the maximum matching — the largest
        // answer in which every nominated member earns a category of its
        // own. `optional: true` keeps the injective per-category "may"
        // (min 0, any saturated subset) — see `categoryRule` below.
        count: {
            min: op.optional === true ? 0 : minCategorizedCover(categories),
            max: keep,
        },
        // Which of `categorizedPick.ts`'s two legality rules validates
        // the submission. Only the MANDATORY offer is a cover ("chooses
        // one card of each colour" — every category must be answered);
        // an `optional: true` offer is a per-category "you may", which is
        // exactly `revealAndCategorize`'s injective rule and stays on the
        // shared default.
        categoryRule: op.optional === true ? undefined : "cover",
        // Policy hint for the bot only (the server ignores it): whether
        // being picked is the good half or the bad half for the chooser.
        pickPolarity:
            op.onPicked === "returnToHand" ? "picked-removed" : "picked-kept",
        prompt: op.prompt ?? "Choose one card of each category.",
    });
    if (picks === undefined) return "suspend"; // enqueued — wait
    return commit(picks);
}

/** Which half of a `chooseCategorized` Op one execution performs (CR 101.4,
 *  issue #3712). `"both"` is every ordinary run; `"choose"` / `"apply"` are
 *  the two passes `execForEach` splits the Op into under `forEach { set:
 *  "players", simultaneous: true }`, so every player's pick precedes every
 *  player's sweep. */
type CategorizedPhase = "both" | "choose" | "apply";

/** Internal, non-authorable marker `execForEach` stamps on a CLONE of the Op
 *  to select its pass — a symbol key, so it is invisible to the validator's
 *  strict key check, to serialization and to the card definition itself. */
const CATEGORIZED_PHASE: unique symbol = Symbol("categorizedPhase");

function categorizedPhaseOf(op: object): CategorizedPhase {
    return (
        (op as { [CATEGORIZED_PHASE]?: CategorizedPhase })[CATEGORIZED_PHASE] ??
        "both"
    );
}

function withCategorizedPhase<T extends object>(
    op: T,
    phase: CategorizedPhase
): T {
    return { ...op, [CATEGORIZED_PHASE]: phase };
}

/** The binding the "choose" pass freezes its answer under. `$`-prefixed so
 *  the forEach body context scopes it per iteration; the `:` is illegal in an
 *  authored binding name, so it can never collide with one. */
const CATEGORIZED_PICKS_BINDING = "$chooseCategorized:picks";

/** Runs an Op list top to bottom (CR 608.2c) against a shared pre-order
 *  `cursor`, stopping at the first Op that suspends (propagating "suspend" so
 *  the caller — a branch's `if`, or the top-level `runEffectScript` — halts
 *  too). Used for BOTH the top-level sequence and each `if` branch, so nesting
 *  is uniform and the checkpoint composes across it (issue #806).
 *
 *  Each Op is assigned its own pre-order position `myPos` (`cursor.pos++`).
 *  When `myPos < cursor.resume` the Op already completed on an earlier run and
 *  is SKIPPED (CR 608.3 — its possibly-irreversible side effect never replays);
 *  the ONE exception is a structural `if`, which must still run so its
 *  predicate re-evaluates and the same branch is descended, keeping the nested
 *  positions aligned (its own leaf Ops are then skipped individually by the
 *  same rule). Before executing an eligible Op the current position is
 *  checkpointed, so a suspension resumes at exactly this Op and its
 *  `requestChoice` / `noteChoice` entries key their `collectedChoices` under
 *  it. Ops whose selector / ref cannot be satisfied are skipped individually
 *  (CR 608.2b). */
function runOpList(
    ctx: SpellContext,
    ops: readonly EffectOp[],
    cursor: Cursor
): OpOutcome {
    for (let i = 0; i < ops.length; i++) {
        const op = ops[i];
        const myPos = cursor.pos++;
        // Already-completed leaf Ops never re-run. The structural constructs
        // `if` / `forEach`, `optionChoice` and
        // `coinFlip` (issue #851) are the exceptions:
        // they must still run so they re-descend / re-iterate / re-branch into
        // the same nested Ops, keeping the pre-order positions aligned across
        // the re-walk (their own leaf Ops are then skipped individually by this
        // same position check) — a suspending Op inside a branch resumes
        // through them.
        if (
            myPos < cursor.resume &&
            op.op !== "if" &&
            op.op !== "forEach" &&
            op.op !== "optionChoice" &&
            op.op !== "coinFlip" &&
            // ADR 0053 (pile division) — `divideIntoPiles` runs a NESTED Op
            // list (`chosenEffect`/`otherEffect`) through this same shared
            // cursor after its own two-step choice resolves; if a body Op
            // inside either list ever suspends, the resume position lands
            // INSIDE that nested body (greater than this Op's own position),
            // so `divideIntoPiles` itself must still re-run to re-descend —
            // exactly like `forEach` re-iterating its body on resume.
            op.op !== "divideIntoPiles"
        ) {
            continue;
        }
        // Checkpoint BEFORE executing (mirrors the engine's stepped-resolve
        // protocol): a suspension inside the Op resumes at THIS position.
        ctx.setScriptCheckpoint(myPos);
        // CR 614.12a / ADR 0100 D5 — an Op that puts a permanent onto the
        // battlefield may PARK it on an "as it enters" choice. The park happens
        // several frames below the executor (inside `createTokenPermanents` /
        // `stageReanimatedOnBattlefield`) and no primitive return value reports
        // it, so it is observed from the outside as a rise in the parked count.
        // It is a suspension in every sense the interpreter cares about — the
        // permanent has NOT entered yet, so no later Op may run (CR 614.12a
        // "that choice is made before the permanent enters"), and the
        // checkpoint must survive so the resumed resolution re-enters at THIS
        // Op instead of replaying the script from position 0 (CR 608.3).
        const parkedBefore = ctx.stagedAsEntersCount();
        // issue #3242 (CR 603.2c) — one Op is one instruction, so every card it
        // puts into a library is ONE `CARDS_PUT_INTO_LIBRARY` event. A
        // structural Op's nested body joins the same batch.
        const outcome = ctx.withCardsPutIntoLibraryBatch(() =>
            (
                OP_EXECUTORS[op.op] as (
                    c: SpellContext,
                    o: EffectOp,
                    cur: Cursor,
                    next?: EffectOp
                ) => OpOutcome
            )(ctx, op, cursor, ops[i + 1])
        );
        if (outcome === "suspend") return "suspend";
        if (ctx.stagedAsEntersCount() > parkedBefore) return "suspend";
    }
}

/** The implicit binding name every ability-site script gets for free: a
 *  snapshot of the source permanent (ADR 0045, issue #803). Lets an ability
 *  Op read "its power / its toughness / its controller" — e.g. "deals damage
 *  equal to its power" — as `{ ref: "$source.power" }` without an explicit
 *  `bind`. The static validator pre-declares it for ability sites. */
export const SOURCE_BINDING = "$source";

/** The implicit binding name an ability-site script gets for the source's
 *  ATTACHMENT HOST (CR 701.3, issue #1341): the permanent `$source` is
 *  currently attached to — the equipped creature of an Equipment, the
 *  enchanted permanent of an Aura. Seeded alongside `$source` whenever the
 *  source has a live `attachedTo`, so an equip/aura ability can act on its
 *  host declaratively ("Equipped creature gets +2/+2", "Regenerate enchanted
 *  creature") instead of reaching for `ctx.getAttachedToId()` in a closure.
 *
 *  It is NOT a target (CR 115.10 — the host is named by the ability's own
 *  text, never chosen), so it needs no `targetRequirement` and is immune to
 *  shroud/protection. An UNATTACHED source simply seeds no binding: every ref
 *  to it then resolves to undefined and the reading Op skips (CR 608.2b —
 *  the ability does as much as it can). */
export const HOST_BINDING = "$host";

/** The implicit binding name an ability-site script gets for the permanent
 *  TAPPED TO PAY its cost (CR 702.184a, issue #10528): Station's "Put a number
 *  of charge counters on this permanent equal to the tapped creature's power"
 *  is `{ ref: "$costTapped.power" }`. Seeded on a FRESH entry when the resolving
 *  stack item recorded exactly one such permanent (`StackItem.costTapped`):
 *  from the live permanent while it is on the battlefield — CR 608.2h reads
 *  the characteristic as the ability resolves — and from the last known
 *  power/toughness stamped at its departure once it has left. Like `$host`,
 *  it is no target (CR 115.10), and an ability that tapped nothing seeds
 *  nothing, so every ref to it skips its Op (CR 608.2b). */
export const TAPPED_BINDING = "$costTapped";

/** The per-iteration binding name a `forEach` body gets for free (ADR 0045,
 *  issue #807): the current member of the iterated set. */
export const EACH_BINDING = "$each";

/** The scope a mode instance's bindings live under (ADR 0094) — in place of a
 *  `forEach` construct's numeric position, so the two can never collide. */
const MODE_INSTANCE_SCOPE = "mode";

// --- forEach construct machinery (ADR 0045, issue #807) ----------------------
//
// forEach composes onto main's pre-order cursor (issue #806) rather than
// introducing a parallel checkpoint: each iteration re-walks the body through
// `runOpList` with the SHARED cursor, so body Ops get fresh positions per
// iteration and a `choice` Op suspension resumes at the exact (iteration, Op)
// via the same position rule. Two things the cursor does NOT give for free,
// handled here:
//   - the FROZEN member set (CR 608.2i): selected once and persisted in
//     `collectedChoices` under a reserved `#forEach:<pos>:` key, so a resume
//     re-iterates the identical set (positions stay aligned) and members
//     leaving mid-iteration are skipped (CR 608.2b), not re-selected out;
//   - PER-ITERATION binding names: every `$`-binding written or read by a body
//     Op is transparently scoped to `@<pos>:<iteration>` via a wrapped
//     SpellContext, so the same `choice` Op prompts fresh each iteration and a
//     picks binding read back inside the iteration is unambiguous, while
//     bindings made BEFORE the construct (an outer `bind`, `$source`) stay
//     readable through a fallback to the unscoped name.

/** Scopes a `$`-binding name to one forEach iteration. `pos` (the construct's
 *  own pre-order position) disambiguates two forEach constructs in the same
 *  script; `iteration` disambiguates iterations, so the SAME `choice` Op's
 *  binding does not collide across iterations. `@` and `:` are illegal in
 *  author binding names (validator-enforced `$[A-Za-z][A-Za-z0-9]*`), so
 *  scoped names can never collide with authored ones. */
function scopeBindingName(
    name: string,
    pos: number | typeof MODE_INSTANCE_SCOPE,
    iteration: number
): string {
    return `${name}@${pos}:${iteration}`;
}

/** Whether a `forEach` body destroys the member it iterates on, directly or
 *  under an `if` ("destroy each nonland permanent with mana value X or less"). */
function destroysEachMember(body: readonly EffectOp[]): boolean {
    return body.some((op) => {
        if (op.op === "if") {
            return (
                destroysEachMember(op.then) || destroysEachMember(op.else ?? [])
            );
        }
        return (
            op.op === "destroy" &&
            "ref" in op.target &&
            op.target.ref === "$each"
        );
    });
}

/** Whether the permanent `id` is a token (CR 111.1). */
function isTokenPermanent(ctx: SpellContext, id: string): boolean {
    return ctx.allPlayerIds.some((playerId) =>
        ctx.getBattlefieldIds(playerId, { isToken: true }).includes(id)
    );
}

/** Whether a `forEach` body destroys or exiles the member it iterates on,
 *  directly or under an `if` — "destroy all …" / "exile all …", one
 *  simultaneous event whose exiles are one occurrence (CR 603.2c). */
function sweepsEachMember(body: readonly EffectOp[]): boolean {
    return body.some((op) => {
        if (op.op === "if") {
            return sweepsEachMember(op.then) || sweepsEachMember(op.else ?? []);
        }
        return (
            (op.op === "destroy" || op.op === "exile") &&
            "ref" in op.target &&
            op.target.ref === "$each"
        );
    });
}

/** Every iteration's capture of the snapshot binding `name`, declared inside
 *  the body of an EARLIER `forEach` of this script (the `boundCount` reader).
 *  The construct that declared it is found by its frozen member set: every
 *  forEach position before the current one that froze a set is probed for
 *  `name` scoped to each of its iterations. The validator makes the name
 *  unique to one forEach body, so the probe can match only that construct;
 *  an iteration whose member had already left never bound it and adds
 *  nothing (CR 608.2b). Read through `recallChoice`, so a reader inside a
 *  later `forEach` body reaches the unscoped rows through its fallback. */
function readIteratedSnapshots(ctx: SpellContext, name: string): string[][] {
    const rows: string[][] = [];
    const current = ctx.getScriptCheckpoint() ?? 0;
    for (let pos = 0; pos < current; pos++) {
        const members = ctx.recallChoice(`#forEach:${pos}:set`);
        if (members === undefined) continue;
        for (let k = 0; k < members.length; k++) {
            const row = ctx.recallChoice(scopeBindingName(name, pos, k));
            if (row !== undefined) rows.push(row);
        }
    }
    return rows;
}

/** Issue #2608 — the UNION of every iteration's capture of the picks binding
 *  `name`, declared inside the body of an EARLIER, COMPLETED `forEach` of this
 *  script: "each player exiles cards … until they exile a nonland card. You
 *  may cast … from among the nonland cards exiled this way" (Etali, Primal
 *  Conqueror). The validator makes such a body picks binding visible past its
 *  construct (`checkOpListRefs`), so only an authored, unscoped `$`-name ever
 *  reaches here, and only after its own unscoped read missed.
 *
 *  COMPLETED is the guard, not a nicety: a reader INSIDE that body whose own
 *  iteration left the binding uncaptured (the walk found no match, CR 609.3)
 *  must read nothing, never an earlier iteration's card — the enclosing
 *  construct has no `#forEach:<pos>:done` marker yet, and once it has one the
 *  marker's body-end position still excludes every reader inside the body
 *  (a re-walk after a later suspension must take the same branches, CR
 *  608.3).
 *  Ids are kept in iteration order (APNAP for a players set, CR 101.4), once
 *  each; no capture anywhere is `undefined`, the uncaptured binding every
 *  reader already skips on. */
function readIteratedPicks(
    ctx: SpellContext,
    name: string
): string[] | undefined {
    if (!name.startsWith("$") || name.includes("@")) return undefined;
    const ids: string[] = [];
    let captured = false;
    const current = ctx.getScriptCheckpoint() ?? 0;
    for (let pos = 0; pos < current; pos++) {
        const done = ctx.recallChoice(forEachDoneKey(pos))?.[0];
        // Not completed, or the reader sits inside its body (a re-walk
        // re-evaluates body Ops after the marker exists): no fallback.
        if (done === undefined || current <= Number(done)) continue;
        const members = ctx.recallChoice(`#forEach:${pos}:set`) ?? [];
        for (let k = 0; k < members.length; k++) {
            const row = ctx.recallChoice(scopeBindingName(name, pos, k));
            if (row === undefined) continue;
            captured = true;
            for (let i = 0; i < row.length; i++) {
                const id = row[i];
                if (!ids.includes(id)) ids.push(id);
            }
        }
    }
    return captured ? ids : undefined;
}

/** The marker a `forEach` construct writes once its LAST iteration has run
 *  (issue #2608), read by {@link readIteratedPicks}. */
function forEachDoneKey(pos: number): string {
    return `#forEach:${pos}:done`;
}

/** The inverse of {@link scopeBindingName}: the AUTHORED name a (possibly
 *  iteration- or mode-scoped) binding or choice id was written under. Only a
 *  `$`-name is ever scoped (`scopedContext`'s `scope`), nested scopes only
 *  append further `@<pos>:<iteration>` segments, and `@` is illegal in an
 *  authored `$`-name, so everything before its first `@` is the name the script
 *  declares. A non-`$` id (an author-supplied `op.id`, which may legally hold
 *  an `@`) passes through untouched, exactly as `scope` passes it through. Issue #4218 — a reader matching a live
 *  `PendingChoice.choiceId` back to its `choice` Op (`choiceFindDestination`)
 *  compared the scoped id against the Op's authored one, so no `choice`
 *  inside a `forEach` body was ever found. */
export function unscopedBindingName(name: string): string {
    if (!name.startsWith("$")) return name;
    const at = name.indexOf("@");
    return at < 0 ? name : name.slice(0, at);
}

/** Wraps a SpellContext so every `$`-binding written or read by a forEach
 *  BODY Op is transparently iteration-scoped: `noteChoice` / `requestChoice`
 *  write under the scoped name, and `recallChoice` reads the scoped name
 *  first, falling back to the unscoped one — that fallback keeps bindings made
 *  BEFORE the construct (an outer `bind`, the implicit `$source`) readable
 *  across every iteration and across suspensions ("bind across iterations",
 *  issue #807). Non-`$` choice ids pass through unscoped. Every other
 *  primitive is the real one — the wrapper is pure name translation, no game
 *  logic (ADR 0045 "one execution path"). */
function scopedContext(
    ctx: SpellContext,
    pos: number | typeof MODE_INSTANCE_SCOPE,
    iteration: number
): SpellContext {
    const scope = (name: string): string =>
        name.startsWith("$") ? scopeBindingName(name, pos, iteration) : name;
    return {
        ...ctx,
        noteChoice: (choiceId, values) =>
            ctx.noteChoice(scope(choiceId), values),
        recallChoice: (choiceId) =>
            ctx.recallChoice(scope(choiceId)) ?? ctx.recallChoice(choiceId),
        requestChoice: (req) =>
            ctx.requestChoice({ ...req, choiceId: scope(req.choiceId) }),
        // CR 107.3f / CR 118.12a — the numeric nomination and the may-pay
        // boolean are scoped for the same reason `requestChoice` is: each
        // stored answer is keyed by `choiceId`, and inside a `forEach` body
        // (or a mode chosen more than once, CR 700.2d) every iteration asks
        // the SAME author binding name. Unscoped, the
        // enqueue still prompts once per iteration (the key folds
        // `resolutionStep`, the Op's per-iteration position), but the READ
        // falls back to the unscoped name and `recallChoice` returns the FIRST
        // key whose suffix matches — so iteration 2 answers for itself and
        // then reads iteration 1's answer (p2 declines a may-pay and is
        // treated as having paid).
        requestNumberChoice: (req) =>
            ctx.requestNumberChoice({ ...req, choiceId: scope(req.choiceId) }),
        requestMayPay: (req) =>
            ctx.requestMayPay({ ...req, choiceId: scope(req.choiceId) }),
    };
}

/** Selects the members of a forEach set (issue #807), ONCE, at construct entry
 *  (CR 608.2i — information from the game is determined only once, as the
 *  effect is applied). Players iterate in APNAP order (CR 101.4: active player
 *  first, then each other player in turn order) — this is what makes choice
 *  Ops inside a players-set body APNAP-ordered decisions. Permanents are
 *  gathered per player in the same APNAP order, optionally scoped to one
 *  controller and filtered (CR 205). */
function selectForEachMembers(
    ctx: SpellContext,
    select: EffectForEachSelector
): string[] {
    if (select.set === "players") return ctx.apNapOrder().slice();
    // CR 508.3b — "those creatures": the group the firing declaration named.
    if (select.set === "eventAttackers") {
        const event = ctx.triggerEvent;
        return event?.type === "ATTACKERS_DECLARED"
            ? event.attackerIds.slice()
            : [];
    }
    // `times` (issue #1368) — N repetitions of the body, N read ONCE here and
    // frozen with the member set (CR 608.2h): the members are iteration
    // indices, never objects. A non-positive or unresolvable count (an
    // uncaptured `bindCount`, CR 609.3) iterates nothing.
    if (select.set === "times") {
        const n = Math.floor(resolveValue(ctx, select.count) ?? 0);
        return Array.from({ length: Math.max(0, n) }, (_, k) => String(k));
    }
    // `bound` (ADR 0049, issue #866): iterate a frozen `string[]` LIST binding
    // (a delayedTrigger list-valued capture, e.g. `$partners`) in stored order.
    // The member ids are read straight off the binding; each is snapshotted at
    // iteration entry by `execForEach`, so a member that has left is skipped
    // there (CR 608.2b). Absent binding (empty capture) → iterate nothing.
    if (select.set === "bound") {
        const ids = readBinding(ctx, select.ref) ?? [];
        return select.filter === undefined
            ? ids
            : exiledMatching(ctx, ids, select.filter);
    }
    // `targets` (issue #1083) — iterate the currently-resolving spell/
    // ability's WHOLE announced target set (Distorting Wake's "X target
    // nonland permanents", Sway of Illusion's "any number of target
    // creatures"), instead of one fixed `{ target: N }` slot. Permanent and
    // player entries are iterable (any other entry kind is skipped rather
    // than erroring); a permanent is snapshotted by the generic branch of
    // `execForEach`'s per-member loop below, exactly like the `permanents`
    // set, a player by the `targets`-specific player branch.
    if (select.set === "targets") {
        // CR 115.4 — "any target" also announces players, who are members of
        // the set like any other target (Meteor Blast's "each of X targets").
        // CR 601.2c + CR 400.7 — `zone: "graveyard"` reads the announced
        // graveyard cards alone (Reap: the opponent picked first is a target
        // of the spell, not a card to return).
        // CR 601.2c + CR 112.1 — `zone: "stack"` reads the announced spells
        // alone ("Exile any number of target spells").
        const members = legalTargetSlots(ctx.targets)
            .filter((t) =>
                select.zone === "graveyard"
                    ? t.type === "graveyard-card"
                    : select.zone === "stack"
                      ? t.type === "spell"
                      : t.type === "permanent" || t.type === "player"
            )
            .map((t) => t.id);
        // "This card and target ...": the source joins while it is still in a
        // graveyard; once it left, it is a new object (CR 400.7).
        if (
            select.includeSource &&
            ctx.getGraveyardCardOwner(ctx.sourceInstanceId) !== undefined &&
            !members.includes(ctx.sourceInstanceId)
        ) {
            members.unshift(ctx.sourceInstanceId);
        }
        return members;
    }
    // CR 607.2a — "all cards exiled with it": the pile stamped with the
    // resolving source by its linked exile instruction(s), plus — behind the
    // source's own departure — the pile it held as it left (CR 113.7a), which
    // a flicker's re-entry has since unstamped for the new object. Cards
    // stamped after the departure resolve below this trigger, so the live
    // read adds only the source's own self-exile.
    if (select.set === "exiledWithSource") {
        const live = ctx
            .getCardsExiledWith(ctx.sourceInstanceId)
            .map((c) => c.id);
        const event = ctx.triggerEvent;
        const departed =
            event?.type === "PERMANENT_LEFT" &&
            event.instanceId === ctx.sourceInstanceId
                ? (event.linkedExileBeforeLeave ?? []).filter(
                      (id) => ctx.getExileCardOwner(id) !== undefined
                  )
                : [];
        const pile = [...new Set(departed.concat(live))];
        // CR 607.2a — "each CREATURE card exiled with it": the filter reads
        // the exiled cards themselves.
        return select.filter ? exiledMatching(ctx, pile, select.filter) : pile;
    }
    let owners: string[];
    if (select.controller !== undefined) {
        const pid = resolvePlayerRef(ctx, select.controller);
        owners = pid === undefined ? [] : [pid];
    } else {
        owners = ctx.apNapOrder().slice();
    }
    // A bulk graveyard-set sweep (issue #1056, CR 404): gather every matching
    // card in the selected graveyard(s), owners in APNAP order. Filtered by the
    // shared card-filter matcher (mirrors `countSet`'s graveyard branch); an
    // absent filter imposes no constraint. Each id binds as a graveyard-card
    // `$each` in `execForEach` (Replenish's "return all enchantment cards";
    // Living Death iterates every player's graveyard).
    if (select.set === "graveyard") {
        return owners.flatMap((pid) => {
            const cards = ctx.getGraveyardCards(pid);
            const filtered = select.filter
                ? cards.filter((c) => matchesCardFilter(ctx, c, select.filter!))
                : cards;
            return filtered.map((c) => c.id);
        });
    }
    const swept = owners.flatMap((pid) =>
        battlefieldIdsFor(ctx, pid, select.filter)
    );
    // CR 108.3 — "all artifacts target player owns": every battlefield is
    // swept, and only the named player's own cards stay members.
    const ownerId =
        select.owner === undefined
            ? undefined
            : (resolvePlayerRef(ctx, select.owner) ?? null);
    const ids =
        ownerId === undefined
            ? swept
            : swept.filter((id) => ctx.getOwnerId(id) === ownerId);
    // Reflexive self-exclude (issue #1957, Waterspout Elemental — "return all
    // OTHER creatures"): drop the resolving ability/spell's own source from
    // the frozen member set. Mirrors `TargetRequirement.excludeSource`'s
    // resolution (`raiseTriggerTargetSelection`, gre/rules.ts), just applied
    // to a non-targeted mass-sweep selector instead of an announced target.
    const withoutSource = select.excludeSource
        ? ids.filter((id) => id !== ctx.sourceInstanceId)
        : ids;
    // CR 115.1 + CR 608.2c — "other" naming the announced target of the
    // sentence before it: the sweep spares what the spell targeted.
    const announced = select.excludeTargets
        ? new Set(
              ctx.targets.flatMap((t) =>
                  t?.type === "permanent" ? [t.id] : []
              )
          )
        : null;
    const members =
        announced === null
            ? withoutSource
            : withoutSource.filter((id) => !announced.has(id));
    // CR 120.1 — "each planeswalker it has dealt damage to this game": only
    // the members on the source's damage history (CR 400.7 keeps a returned
    // permanent off it, `forgetDamageToEnteringObject`).
    if (!select.damagedBySourceThisGame) return members;
    const damaged = new Set(ctx.getPermanentsDamagedBySource());
    return members.filter((id) => damaged.has(id));
}

/** CR 110.4a + CR 400.7 — the members of a frozen id list that are still in
 *  an exile zone and match `filter` ("all PERMANENT cards exiled this way"),
 *  in list order. A member that has left exile is a new object the list no
 *  longer names, so it is dropped rather than read elsewhere. */
function exiledMatching(
    ctx: SpellContext,
    ids: readonly string[],
    filter: EffectCardFilter
): string[] {
    const out: string[] = [];
    for (let i = 0; i < ids.length; i++) {
        const owner = ctx.getExileCardOwner(ids[i]);
        if (owner === undefined) continue;
        const card = ctx.getExileCards(owner).find((c) => c.id === ids[i]);
        if (card !== undefined && matchesCardFilter(ctx, card, filter)) {
            out.push(ids[i]);
        }
    }
    return out;
}

/** Executes one `forEach` construct (ADR 0045, issue #807) against the shared
 *  pre-order cursor. The construct's own position (checkpointed by `runOpList`
 *  just before dispatch) keys the frozen member set; each iteration binds
 *  `$each`, then re-walks the body through `runOpList` so a body `choice` Op's
 *  suspension resumes at its exact (iteration, Op) position (CR 608.3). */
function execForEach(
    ctx: SpellContext,
    op: OpOf<"forEach">,
    cursor: Cursor
): OpOutcome {
    // The construct's own pre-order position — committed by `runOpList` right
    // before dispatch, and stable across suspensions (the deterministic walk
    // reaches this forEach at the same position every time). Captured ONCE
    // here because the body's `runOpList` overwrites the checkpoint per Op.
    const pos = ctx.getScriptCheckpoint() ?? 0;
    const setKey = `#forEach:${pos}:set`;

    let members = ctx.recallChoice(setKey);
    if (members === undefined) {
        // Construct entry: determine the set ONCE and freeze it (CR 608.2i).
        members = selectForEachMembers(ctx, op.select);
        // CR 702.89a — "destroy each" is one event: a host is reached before
        // its own Aura, which would otherwise be gone before it could save it.
        if (destroysEachMember(op.effects)) {
            members = attachmentsLast(members, ctx.getAttachedTo);
        }
        ctx.noteChoice(setKey, members);
        // CR 608.2c — the same frozen set under the name a later "those
        // creatures" iterates it by.
        if (op.bindAll !== undefined) ctx.noteChoice(op.bindAll, members);
    }

    // Simultaneous batch reanimation (CR 400.7 / 614-batch, issue #1094):
    // bypass the per-member `runOpList` walk entirely. The validator
    // guarantees a graveyard-card set (the bulk `graveyard` sweep, or the
    // announced `targets` narrowed to the graveyard) and a single reanimating
    // `moveZone` body when `simultaneous` is set, so the WHOLE frozen member
    // set moves through `returnCardSetToBattlefield` in one call — every
    // reanimated permanent stages onto the battlefield before ANY of them
    // runs its grant/ETB pass (no partial-sibling visibility). Never
    // suspends, but is NOT naturally idempotent (unlike the per-member path,
    // whose individual body Ops are each checkpoint-gated by `runOpList`), so
    // the result is persisted under its own key — `forEach` is a "structural
    // construct" that always re-descends on a re-walk (a LATER Op suspending
    // elsewhere in the script), and without this guard a resume would
    // re-run the batch move a second time.
    const sweepsGraveyardCards =
        op.select.set === "graveyard" ||
        (op.select.set === "targets" && op.select.zone === "graveyard");
    if (
        (sweepsGraveyardCards ||
            op.select.set === "exiledWithSource" ||
            op.select.set === "bound") &&
        op.simultaneous
    ) {
        // CR 607.2a — the linked exile pile batches the same way, from exile;
        // so does a frozen "exiled this way" list (CR 608.2c), whose body the
        // validator holds to the same `from: "exile"` return.
        const fromZone = sweepsGraveyardCards ? "graveyard" : "exile";
        const resultKey = `#forEach:${pos}:simultaneousResult`;
        if (ctx.recallChoice(resultKey) === undefined) {
            const body = op.effects[0] as {
                controller?: EffectPlayerRef;
                tapped?: boolean;
                entersWithCounters?: Readonly<Record<string, number>>;
                entersAlsoAs?: EntryAdditions;
            };
            // Mirrors the per-member `moveZone` path: an explicit `controller`
            // override that fails to resolve skips the WHOLE batch (CR
            // 608.2b), rather than silently falling back to owner control.
            let controllerId: string | undefined;
            let controllerUnresolvable = false;
            if (body.controller) {
                controllerId = resolvePlayerRef(ctx, body.controller);
                controllerUnresolvable = controllerId === undefined;
            }
            const entries: { playerId: string; cardInstanceId: string }[] = [];
            if (!controllerUnresolvable) {
                const idList = members;
                for (let j = 0; j < idList.length; j++) {
                    const id = idList[j];
                    const owner =
                        fromZone === "graveyard"
                            ? ctx.getGraveyardCardOwner(id)
                            : ctx.getExileCardOwner(id);
                    // A member that already left the graveyard mid-resolution
                    // is skipped (CR 608.2b) — never reaches the primitive.
                    if (owner !== undefined) {
                        entries.push({ playerId: owner, cardInstanceId: id });
                    }
                }
            }
            // CR 110.5b — "…to the battlefield tapped" is part of each
            // member's entry, so an "enter untapped" replacement (CR 614.1d)
            // applies and nothing BECOMES tapped (CR 603.2e).
            const entered = controllerUnresolvable
                ? []
                : ctx.returnCardSetToBattlefield(
                      entries,
                      controllerId,
                      fromZone,
                      body.tapped ? { entersTapped: true } : undefined,
                      // CR 122.6 / 205.1b — "with a flying counter on it",
                      // "a 1/1 Spirit in addition to its other types": part
                      // of each member's entry, never a change after it.
                      body.entersWithCounters || body.entersAlsoAs
                          ? {
                                ...(body.entersWithCounters
                                    ? { entryCounters: body.entersWithCounters }
                                    : {}),
                                ...(body.entersAlsoAs
                                    ? { entersAlsoAs: body.entersAlsoAs }
                                    : {}),
                            }
                          : undefined
                  );
            ctx.noteChoice(resultKey, entered);
        }
        return undefined;
    }

    // Choices first, actions together (CR 101.4, issue #1872). The rule's own
    // example is Innocent Blood's line: "First, the active player chooses a
    // creature they control. Then each of the nonactive players, in turn
    // order, chooses a creature they control. Then all creatures chosen this
    // way are sacrificed simultaneously." The default per-member walk applies
    // each member's action the moment its own choice resolves, so a later
    // chooser decides against a board an earlier member's action already
    // changed — and CR 101.4b says a player knows the previous players'
    // CHOICES, not the results of acting on them.
    //
    // Unlike the graveyard batch above this does NOT bypass `runOpList`: it
    // walks the SAME body Ops in the same deterministic pre-order, just
    // re-sequenced into two passes — every choice for every member, then every
    // action for every member. That keeps the whole suspend/resume machinery
    // intact (positions stay monotonic and stable across a re-walk, so a
    // suspension in pass 1 resumes at exactly its own member's choice, and
    // every already-completed Op is skipped by the same `cursor.resume` rule).
    // The validator constrains the body to `[choice, sacrifice|discard]` or a
    // may-pay-or-damage tree, so pass 2 holds no suspending Op and cannot
    // interleave a prompt back into the applied half.
    if (op.select.set === "players" && op.simultaneous) {
        // The validator admits two bodies: `[choice, sacrifice|discard]`
        // (the halves are already two Ops) and a lone `chooseCategorized`
        // with a sweep (issue #3712), which is BOTH halves in one Op — run it
        // once per pass, in its "choose" then its "apply" phase.
        // The third, a may-pay-or-damage tree (CR 101.4 "unless they pay"),
        // is split by leaf kind: the decide phase keeps its `mayPay`s, the
        // act phase its `dealDamage`s, both under the same binding-only `if`s.
        const categorized =
            op.effects.length === 1 && op.effects[0].op === "chooseCategorized";
        const mayPayBody = isSimultaneousPlayerMayPayBody(op.effects);
        const choiceOps = categorized
            ? [withCategorizedPhase(op.effects[0], "choose")]
            : mayPayBody
              ? mayPayBodyPhase(op.effects, "decide")
              : op.effects.slice(0, 1);
        const applyOps = categorized
            ? [withCategorizedPhase(op.effects[0], "apply")]
            : mayPayBody
              ? mayPayBodyPhase(op.effects, "act")
              : op.effects.slice(1);
        // Pass 1 — every player's decision, APNAP order (CR 101.4), nothing
        // applied yet.
        for (let k = 0; k < members.length; k++) {
            const eachId = scopeBindingName(EACH_BINDING, pos, k);
            if (ctx.recallChoice(eachId) === undefined) {
                ctx.noteChoice(eachId, [members[k]]);
            }
            const outcome = runOpList(
                scopedContext(ctx, pos, k),
                choiceOps,
                cursor
            );
            if (outcome === "suspend") return "suspend";
        }
        // Pass 2 — "Then the actions happen simultaneously." Each member acts
        // on the pick frozen in pass 1; no trigger resolves in between (the
        // engine's trigger scan runs after the whole resolution), so the
        // deaths / discards are one observable batch.
        for (let k = 0; k < members.length; k++) {
            const outcome = runOpList(
                scopedContext(ctx, pos, k),
                applyOps,
                cursor
            );
            if (outcome === "suspend") return "suspend";
        }
        return undefined;
    }

    // CR 603.2c — a sweep that destroys or exiles each member is one event:
    // every card it puts into exile, directly or through a CR 614 replacement
    // (Rest in Peace), is one `CARDS_EXILED`, and a "destroy each" reads every
    // member's indestructible (CR 702.12b) before any member is destroyed. A
    // body that suspends closes the event with the cards already exiled; the
    // resume skips their completed Ops, so no card is reported twice.
    const frozen = members;
    return sweepsEachMember(op.effects)
        ? ctx.asOneEvent(
              () => runForEachMembers(ctx, op, cursor, pos, frozen),
              destroysEachMember(op.effects) ? frozen : undefined
          )
        : runForEachMembers(ctx, op, cursor, pos, frozen);
}

/** The per-member walk of a `forEach`: binds `$each` per iteration, then runs
 *  the body through `runOpList`, so a suspension resumes at its exact
 *  (iteration, Op) position. */
function runForEachMembers(
    ctx: SpellContext,
    op: OpOf<"forEach">,
    cursor: Cursor,
    pos: number,
    members: readonly string[]
): OpOutcome {
    for (let k = 0; k < members.length; k++) {
        const inner = scopedContext(ctx, pos, k);
        // Bind `$each` once per iteration (a resume mid-iteration keeps the
        // persisted binding authoritative — the member may have changed or
        // left since, CR 603.10 LKI). The suffix-scanning recall makes the
        // guard prefix-agnostic.
        const eachId = scopeBindingName(EACH_BINDING, pos, k);
        if (ctx.recallChoice(eachId) === undefined) {
            if (op.select.set === "times") {
                // issue #1368 — an iteration index is not an object: `$each`
                // stays unbound (the validator rejects a body reading it).
            } else if (op.select.set === "players") {
                ctx.noteChoice(eachId, [members[k]]);
            } else if (op.select.set === "graveyard") {
                // Graveyard-set member (issue #1056): bind `$each` as a
                // graveyard-card snapshot BEFORE the body acts on it (CR 608.2h
                // — so a later ref reads last-known information across the zone
                // change). A member that already left the graveyard resolves to
                // no owner → leave `$each` uncaptured (CR 608.2b, the body skips).
                const owner = ctx.getGraveyardCardOwner(members[k]);
                if (owner !== undefined) {
                    bindSnapshot(ctx, eachId, {
                        type: "graveyard-card",
                        id: members[k],
                        playerId: owner,
                    });
                }
            } else if (
                op.select.set === "targets" &&
                op.select.zone === "graveyard"
            ) {
                // CR 608.2h — a graveyard-card target: snapshot it in its
                // owner's graveyard before the body moves it.
                const owner = ctx.getGraveyardCardOwner(members[k]);
                if (owner !== undefined) {
                    bindSnapshot(ctx, eachId, {
                        type: "graveyard-card",
                        id: members[k],
                        playerId: owner,
                    });
                }
            } else if (
                op.select.set === "targets" &&
                op.select.zone === "stack"
            ) {
                // CR 608.2b — a spell target still on the stack: snapshot it
                // so a stack verb reads it as `$each`. One that already left
                // stays uncaptured and its body skips.
                const spell = { type: "spell" as const, id: members[k] };
                if (ctx.findController(spell) !== undefined) {
                    bindSnapshot(ctx, eachId, spell);
                }
            } else if (
                op.select.set === "targets" &&
                legalTargetSlots(ctx.targets).some(
                    (t) => t.type === "player" && t.id === members[k]
                )
            ) {
                // A player target of the announced set: snapshot it as a
                // player so `{ ref: "$each" }` resolves to it (`resolveObjectRef`).
                bindSnapshot(ctx, eachId, {
                    type: "player",
                    id: members[k],
                });
            } else if (ctx.getOwnerId(members[k]) !== undefined) {
                // Snapshot BEFORE the body acts on the member (CR 608.2h).
                bindSnapshot(ctx, eachId, {
                    type: "permanent",
                    id: members[k],
                });
            }
            // The frozen-set member already left its zone: `$each` is EMPTY for
            // this iteration, and body Ops reading it skip. Written as an
            // explicit empty capture, never left absent: an absent `$each`
            // falls through `readBinding` to `readIteratedPicks`, which hands
            // back the union of an EARLIER completed forEach's `$each`
            // snapshots, so the body would act on (or crash reading) a member
            // of another construct (Sundering Titan: a dual land picked for two
            // basic land types, gone by the second forEach).
            if (
                op.select.set !== "times" &&
                ctx.recallChoice(eachId) === undefined
            ) {
                ctx.noteChoice(eachId, []);
            }
        }
        const outcome = runOpList(inner, op.effects, cursor);
        if (outcome === "suspend") return "suspend";
    }
    return undefined;
}

/** Executes an Op sequence (CR 608.2c) through `runOpList`, checkpointing a
 *  PRE-ORDER position in the stack item (issue #805 / #806) so a suspending Op
 *  — anywhere in the nested tree, including AFTER a side-effecting Op inside an
 *  `if` branch — resumes at the SAME Op. Completed (possibly irreversible) Ops
 *  never re-run (CR 608.3): on resume the tree is re-walked and every Op before
 *  the checkpointed position is skipped, so a pre-op inside a branch fires
 *  exactly once. Ops whose selector or ref cannot be satisfied are skipped
 *  individually — the rest of the script still runs (CR 608.2b, "the spell does
 *  as much as it can").
 *
 *  Same code path for spell and ability sites (ADR 0045 "one execution path").
 *  The only site-dependent seam is the implicit `$source` binding: when the
 *  resolving item's source is a permanent on the battlefield — always true for
 *  activated and triggered abilities (`ctx.sourceInstanceId` is the source
 *  permanent, CR 602.2 / 603.10), never for a spell (its source is the stack
 *  item itself) — its characteristics are snapshotted BEFORE any Op runs so a
 *  `{ ref: "$source.power" }` reads last-known information (CR 608.2h). A spell
 *  simply has no `$source`, and `getOwnerId` returning undefined skips the bind
 *  with no behaviour change. The snapshot is taken only on a FRESH entry
 *  (checkpoint unset): on a resume the persisted snapshot is authoritative —
 *  re-reading the live permanent could observe a post-suspension state, or a
 *  source that has since left the battlefield (CR 603.10 LKI). */
export function runEffectScript(
    ctx: SpellContext,
    effects: readonly EffectOp[]
): void {
    const checkpoint = ctx.getScriptCheckpoint();
    if (checkpoint === undefined) seedSourceBindings(ctx);
    // A fresh run resumes from position 0 (nothing skipped); a resume skips
    // every Op before the checkpointed position across the whole nested tree.
    const cursor: Cursor = { pos: 0, resume: checkpoint ?? 0 };
    const outcome = runOpList(ctx, effects, cursor);
    if (outcome === "suspend") return; // engine sees pendingChoices > 0
    // Completed — clear the checkpoint so the item carries no stale
    // `resolutionStep` into its next zone (the engine clears
    // `collectedChoices` itself when the item leaves the stack).
    ctx.clearScriptCheckpoint();
}

/** One announced MODE INSTANCE at resolution (ADR 0094): the chosen mode's
 *  Effect Script and the slice of the item's flat target list it owns. */
export interface ModeInstanceScript {
    effects: readonly EffectOp[];
    targets: (TargetSelection | undefined)[];
}

/** Resolves several announced mode instances as ONE script (ADR 0094). CR
 *  608.2c / 700.2d — the instances run in the order written, a repeated mode
 *  "as if that mode appeared that many times in sequence".
 *
 *  They share the pre-order cursor, exactly as a `forEach` body's iterations
 *  do, so every Op of every instance has a distinct position: a suspension in
 *  instance 2 resumes there, and instance 1's side effects never replay. Two
 *  things are per instance:
 *    - `targets` — the instance's own slice, so its script reads `{ target: 0 }`
 *      as ITS first target;
 *    - `$`-binding names — scoped per instance through the same wrapper
 *      `forEach` uses, so a mode chosen twice binds and prompts afresh the
 *      second time instead of reading the first instance's answer. */
export function runModeInstanceScripts(
    ctx: SpellContext,
    instances: readonly ModeInstanceScript[]
): void {
    const checkpoint = ctx.getScriptCheckpoint();
    if (checkpoint === undefined) seedSourceBindings(ctx);
    const cursor: Cursor = { pos: 0, resume: checkpoint ?? 0 };
    for (let k = 0; k < instances.length; k++) {
        const instanceCtx: SpellContext = {
            ...scopedContext(ctx, MODE_INSTANCE_SCOPE, k),
            targets: instances[k].targets,
        };
        if (runOpList(instanceCtx, instances[k].effects, cursor) === "suspend")
            return;
    }
    ctx.clearScriptCheckpoint();
}

/** True when every use of binding `name` in a delayed-trigger body is the
 *  `watch` of a nested `delayedTrigger` ("Sacrifice it when you lose control
 *  of this creature": the watched source is the link, nothing else reads it).
 *  A missing referent then only means that watch is never created (CR 603.7a
 *  — "the delayed ability never triggers"), so the outer trigger still is. */
function readOnlyAsNestedWatch(
    effects: readonly EffectOp[],
    name: string
): boolean {
    let watches = 0;
    let uses = 0;
    const walk = (node: unknown, isWatch: boolean): void => {
        if (Array.isArray(node)) {
            for (let i = 0; i < node.length; i++) walk(node[i], false);
            return;
        }
        if (typeof node !== "object" || node === null) {
            if (node === name || String(node).startsWith(name + ".")) {
                uses++;
                if (isWatch) watches++;
            }
            return;
        }
        const fields = Object.entries(node);
        for (let i = 0; i < fields.length; i++) {
            const [k, v] = fields[i];
            if (k === "watch" && typeof v === "object" && v !== null) {
                walk((v as { ref?: unknown }).ref, true);
                if (Object.keys(v).length > 1) uses++;
                continue;
            }
            walk(v, false);
        }
    };
    walk(effects, false);
    return uses > 0 && uses === watches;
}

/** Seeds the implicit `$source` / `$host` snapshot bindings on a FRESH entry
 *  (see `runEffectScript`). */
function seedSourceBindings(ctx: SpellContext): void {
    seedCostTappedBinding(ctx);
    // CR 400.7 — a same-id permanent back on the battlefield is a NEW object
    // with no relation to this ability: `sourceLkiMatchesFilter` answers only
    // once the source has departed, so nothing is seeded from the returned one
    // and `$source` reads skip exactly as for a source that stayed gone.
    if (ctx.sourceLkiMatchesFilter({}) !== undefined) {
        // CR 608.2h — the departed source's power is read as it last existed:
        // a numeric `$source.power` binding stands in for the snapshot.
        const lkiPower = ctx.getSourceLkiPower?.();
        if (lkiPower !== undefined)
            ctx.noteChoice("$source.power", writeTaggedNumber(lkiPower));
        return;
    }
    if (ctx.getOwnerId(ctx.sourceInstanceId) !== undefined) {
        bindSnapshot(ctx, SOURCE_BINDING, {
            type: "permanent",
            id: ctx.sourceInstanceId,
        });
        // `$host` (issue #1341) — the source's attachment host, seeded on the
        // same FRESH entry as `$source` and under the same CR 603.10 / 608.2h
        // last-known-information rule: an Equipment that is unattached (or
        // whose host has left) seeds nothing, and every ref to it skips its Op
        // (CR 608.2b). Read from the live link at resolution start, which is
        // the moment CR 608.2 fixes the ability's subject.
        const hostId = ctx.getAttachedToId();
        if (hostId !== undefined && ctx.getOwnerId(hostId) !== undefined) {
            bindSnapshot(ctx, HOST_BINDING, {
                type: "permanent",
                id: hostId,
            });
        } else if (hostId !== undefined && ctx.apNapOrder().includes(hostId)) {
            // CR 702.5d — an Aura enchanting a PLAYER: `$host` is that
            // player, stored as a players-set member reads (`[playerId]`), so
            // "enchanted player" is a bare `{ ref: "$host" }` player ref.
            ctx.noteChoice(HOST_BINDING, [hostId]);
        }
        return;
    }
    // CR 113.6b — an ability that DECLARES it functions from exile
    // (`TriggeredAbility.zone: "exile"`) has the exiled card itself as its
    // source, so `$source` is that card, carried as the generic
    // non-battlefield card selection `resolveObjectRef`'s own exile fallback
    // produces. "Remove a counter from it" / "put it into your graveyard" then
    // reach it declaratively. Gated on the declaration, never on where the
    // card is found: a card exiled as its ability's COST (Eternalize) keeps
    // `createTokenCopy`'s own recovery path.
    if (!ctx.abilityFunctionsFromExile) return;
    const exileOwner = ctx.getExileCardOwner(ctx.sourceInstanceId);
    if (exileOwner !== undefined) {
        bindSnapshot(ctx, SOURCE_BINDING, {
            type: "graveyard-card",
            id: ctx.sourceInstanceId,
            playerId: exileOwner,
        });
    }
}

/** CR 702.184a / 608.2h — seeds `$costTapped` (see {@link TAPPED_BINDING}). */
function seedCostTappedBinding(ctx: SpellContext): void {
    const tapped = ctx.getCostTapped();
    if (tapped === undefined) return;
    if (tapped.lkiPower === undefined) {
        bindSnapshot(ctx, TAPPED_BINDING, { type: "permanent", id: tapped.id });
        return;
    }
    // Departed: the snapshot row carries the last known power and toughness
    // stamped at the departure funnel; the rest of the row is the object's
    // identity only, since nothing reads more of a cost-tapped creature.
    const row: string[] = [];
    row[SNAP_POWER] = String(tapped.lkiPower);
    row[SNAP_TOUGHNESS] = String(tapped.lkiToughness ?? 0);
    row[SNAP_CONTROLLER] = "";
    row[SNAP_ID] = tapped.id;
    row[SNAP_MANA_VALUE] = "0";
    row[SNAP_OWNER] = "";
    row[SNAP_IS_PERMANENT_CARD] = "1";
    row[SNAP_TYPES] = "";
    row[SNAP_SUBTYPES] = "";
    row[SNAP_NAME] = "";
    ctx.noteChoice(TAPPED_BINDING, row);
}

/** Compiles an Effect Script into a plain resolve closure so it flows
 *  through the exact same dispatch seam (`getResolveFn`) as imperative
 *  cards — the engine never grows a second resolution path. */
export function compileEffectScript(
    effects: readonly EffectOp[]
): (ctx: SpellContext) => void {
    return (ctx) => runEffectScript(ctx, effects);
}

// --- delayedTrigger Op machinery (CR 603.7, ADR 0048) ------------------------

/** The `triggerId` every inline-body DelayedTriggerInstance carries (ADR
 *  0048). Inline instances never look a template up by id — the body rides on
 *  the instance — but `triggerId` is required (and marks the fired stack item
 *  as a delayed ability everywhere `delayedTriggerId` is checked), so a
 *  reserved sentinel fills it. `$` is illegal in card-def template ids by
 *  convention, so the sentinel can never collide with a real template. */
export const INLINE_DELAYED_TRIGGER_ID = "$inline-effects";

/** Resolves one `capture` value of a `delayedTrigger` Op (ADR 0048) to the
 *  single serializable string persisted in the instance payload:
 *  - a literal string is stored as-is;
 *  - `{ target: n }` — the announced slot's object/player id;
 *  - `{ ref: "$x" }` (bare) — the bound snapshot's instance id, or a player
 *    binding's player id (the stored arrays are 4-slot snapshots vs
 *    single-element player bindings — validator-typed families);
 *  - `{ ref: "$x.controller" }` — the bound snapshot's controller.
 *  Returns undefined when the slot/binding cannot be resolved — the capture
 *  is then omitted and body Ops reading it skip at fire time (CR 608.2b). */
function resolveCaptureSource(
    ctx: SpellContext,
    source: EffectCaptureSource
): string | undefined {
    if (typeof source === "string") return source;
    if ("target" in source) return ctx.targets[source.target]?.id;
    // A `{ select }` LIST source (ADR 0049, issue #866) never reaches here — the
    // `delayedTrigger` executor routes it to `resolveCaptureListSource` — but
    // narrow it out so the remaining single-value ref shapes type-check.
    if ("select" in source) return undefined;
    // A `{ value }` number is a reflexiveTrigger-only shape (validator-enforced).
    if ("value" in source) return undefined;
    // `$event.<field>` capture (ADR 0049, issue #865) — flatten the firing
    // event to its id at scheduling time; the body re-binds it fresh at fire
    // time (object → snapshot, player → player binding, per ADR 0048).
    if (isEventRef(source.ref)) return resolveEventRef(ctx, source.ref)?.id;
    const parsed = parseRef(source.ref);
    if (parsed) {
        // Property refs: only `.controller` is capturable (validator-enforced
        // — power/toughness captures have no fire-time re-binding semantics).
        if (parsed.property !== "controller") return undefined;
        return readBinding(ctx, parsed.binding)?.[SNAP_CONTROLLER];
    }
    if (!source.ref.startsWith("$")) return undefined;
    const stored = readBinding(ctx, source.ref);
    if (!stored) return graveyardSourceCapture(ctx, source.ref);
    return stored.length === 1 ? stored[PLAYER_BINDING_ID] : stored[SNAP_ID];
}

/** CR 113.6m + CR 603.7c — the card a graveyard-functioning triggered ability
 *  is printed on, captured where it sits: `$source` is seeded only for a
 *  source on the battlefield (or one declared to function from exile), so a
 *  "return this card from your graveyard … at the beginning of the next end
 *  step" would otherwise capture nothing and never be scheduled. Undefined
 *  for any other ref, an undeclared ability, or a source no longer in a
 *  graveyard (CR 400.7). */
function graveyardSourceCapture(
    ctx: SpellContext,
    ref: string
): string | undefined {
    if (ref !== SOURCE_BINDING || !ctx.abilityFunctionsFromGraveyard)
        return undefined;
    return ctx.getGraveyardCardOwner(ctx.sourceInstanceId) !== undefined
        ? ctx.sourceInstanceId
        : undefined;
}

/** CR 611.2c (issue #3379) — resolves a `grantAbility` capture map to the
 *  grant's frozen payload, with `delayedTrigger`'s key convention (the `$`
 *  sigil stripped, ADR 0048) and scalar sources. `null` when any capture
 *  fails to resolve: a granted ability whose referent was never there would
 *  fire forever and act on no one, so nothing is granted. */
function resolveGrantCapture(
    ctx: SpellContext,
    capture: Record<string, EffectCaptureSource>
): TriggerGrantPayload | null {
    const payload: Record<string, string> = {};
    const entries2 = Object.entries(capture);
    for (let i = 0; i < entries2.length; i++) {
        const [name, source] = entries2[i];
        const value = resolveCaptureSource(ctx, source);
        if (value === undefined) return null;
        payload[name.slice(1)] = value;
    }
    return payload;
}

/** Resolves ONE `reflexiveTrigger` capture (CR 603.12). Differs from
 *  `resolveCaptureSource` in exactly one, deliberate way: a BARE binding ref
 *  (`{ ref: "$sac" }`) carries the WHOLE recorded binding across verbatim
 *  instead of flattening it to an instance id.
 *
 *  That is what makes CR 608.2h last-known information survive. A delayed
 *  trigger fires much later, so re-reading a captured id fresh at fire time is
 *  right (the object may have changed). A reflexive trigger's whole reason to
 *  exist is to act on what the resolving effect JUST did — typically to an
 *  object that is no longer on the battlefield ("sacrifice a creature … where
 *  X is THAT creature's power"). Re-binding by id would find nothing;
 *  re-noting the snapshot verbatim keeps power/toughness/controller/owner
 *  readable. `runDelayedTriggerBody`'s array branch already re-notes a
 *  `string[]` payload value unchanged, so every binding family — object
 *  snapshot, `choice` picks, player — round-trips through the same path with
 *  no new plumbing. */
function resolveReflexiveCaptureSource(
    ctx: SpellContext,
    source: EffectCaptureSource
): string | string[] | undefined {
    if (typeof source === "string") return source;
    if ("target" in source) return ctx.targets[source.target]?.id;
    // A `{ select }` LIST source is a delayedTrigger-only shape (the
    // validator rejects it here); narrow it out.
    if ("select" in source) return undefined;
    // CR 608.2h — a number, frozen now as the binding the body reads.
    if ("value" in source) {
        const value = resolveValue(ctx, source.value);
        return value === undefined ? undefined : writeTaggedNumber(value);
    }
    // `$event.<field>` — a reflexive trigger has no firing event of its own
    // (it triggers off the resolving effect's action, CR 603.12), so the
    // validator rejects an event ref here; narrow it out defensively.
    if (isEventRef(source.ref)) return undefined;
    const parsed = parseRef(source.ref);
    if (parsed) {
        // Property refs: only `.controller` (a player binding at the far end),
        // matching the delayed-trigger capture vocabulary.
        if (parsed.property !== "controller") return undefined;
        return readBinding(ctx, parsed.binding)?.[SNAP_CONTROLLER];
    }
    if (!source.ref.startsWith("$")) return undefined;
    // Bare binding ref — carry the recorded binding VERBATIM (see above).
    return readBinding(ctx, source.ref);
}

/** Resolves a `delayedTrigger` LIST-valued capture (ADR 0049, issue #866) to
 *  the frozen `string[]` of instance ids persisted in the payload, at
 *  SCHEDULING (cast) time — freeze-at-cast, not fire-time (combat state is
 *  live-only, so a fire-time scan returns empty once the target itself died).
 *
 *  v1's only set is `combatPartners of { target: n }` — the creatures that
 *  BLOCKED OR WERE BLOCKED BY the announced target this turn (CR 509.1h,
 *  bidirectional): the target's blockers (attacker → blockers direction) plus
 *  the attackers the target blocked (the inverse scan). Returns [] when the
 *  target slot is gone or the pairing is empty (the body's forEach iterates
 *  nothing, CR 608.2b). Order is deterministic (block-graph insertion order),
 *  deduped by a Set. */
function resolveCaptureListSource(
    ctx: SpellContext,
    select: EffectListSelector
): string[] {
    // `bound` (issue #3812): the ids an EARLIER Op's picks/list binding holds
    // (the validator pins the family), frozen verbatim — "those cards" a
    // whole-zone `moveZone`'s `bindAll` exiled. An unbound ref (the zone was
    // empty) freezes nothing, so the body's reader skips (CR 609.3).
    if (select.set === "bound")
        return (readBinding(ctx, select.ref) ?? []).slice();
    const targetId = ctx.targets[select.of.target]?.id;
    if (targetId === undefined) return [];
    const blockGraph = ctx.getBlockersByAttacker();
    const partners = new Set<string>();
    // "were blocked by it": the target attacked — its blockers are partners.
    const idList = blockGraph[targetId] ?? [];
    for (let i = 0; i < idList.length; i++) {
        const id = idList[i];
        partners.add(id);
    }
    // "blocked it": the target blocked — the attackers whose blocker list
    // contains the target are partners (CR 509.1h inverse direction).
    const entries2 = Object.entries(blockGraph);
    for (let i = 0; i < entries2.length; i++) {
        const [attackerId, blockerIds] = entries2[i];
        if (blockerIds.includes(targetId)) partners.add(attackerId);
    }
    return [...partners];
}

/** Runs a fired INLINE delayed-trigger body (CR 603.7a, ADR 0048). On a FRESH
 *  entry (no checkpoint) the persisted payload becomes the body's initial
 *  binding environment: a captured id that names a player becomes a player
 *  binding; a live battlefield permanent becomes a FRESH snapshot — the body
 *  acts on the object's CURRENT state, and destroy/exile-style Ops re-check
 *  battlefield presence through the snapshot id exactly as `$each` does;
 *  anything else stays uncaptured, so body Ops reading it skip (CR 608.2b —
 *  the object left before the trigger fired). On a RESUME (a body choice /
 *  mayPay suspended) the persisted bindings are authoritative — seeding is
 *  skipped so last-known information is not re-read (CR 603.10). */
export function runDelayedTriggerBody(
    ctx: SpellContext,
    effects: readonly EffectOp[],
    payload: Record<string, string | string[]>
): void {
    if (ctx.getScriptCheckpoint() === undefined) {
        const entries2 = Object.entries(payload);
        for (let i = 0; i < entries2.length; i++) {
            const [key, value] = entries2[i];
            // Payload keys are stored with the `$` binding sigil stripped
            // (Convex reserves a leading `$` on field names); re-add it to
            // recover the binding name. A legacy already-`$`-prefixed key is
            // tolerated so an in-flight payload keeps binding correctly.
            const name = key.startsWith("$") ? key : "$" + key;
            // LIST capture (ADR 0049, issue #866): the frozen `string[]` of ids
            // becomes a list binding a `forEach { set: "bound", ref }` iterates.
            // Stored raw (member ids only) — the forEach snapshots each member
            // afresh at iteration entry, so a member that has since left the
            // battlefield is skipped there (CR 608.2b), not here.
            if (Array.isArray(value)) {
                ctx.noteChoice(name, value);
                continue;
            }
            if (ctx.allPlayerIds.includes(value)) {
                ctx.noteChoice(name, [value]);
            } else if (ctx.getOwnerId(value) !== undefined) {
                bindSnapshot(ctx, name, { type: "permanent", id: value });
            } else {
                // issue #1470 — the DEPARTED-OBJECT case. An instance
                // leave-watch body (`leaves-battlefield[-indefinite]`) fires
                // precisely BECAUSE the captured object left the battlefield,
                // so the battlefield lookup above always misses for it and the
                // binding would be dropped — leaving earthbend's "return it to
                // the battlefield tapped" with nothing to return. Fall back to
                // the graveyard, then exile (a `graveyardDestinationFor`
                // redirect), and bind a non-permanent snapshot carrying the id.
                // This does NOT resurrect any pre-existing CR 608.2b skip:
                // `resolveObjectRef` is battlefield(+hand)-scoped, so every Op
                // that acts on a live permanent still finds nothing; only
                // `moveZone`'s explicit `from:` return path (issue #1469) reads
                // the id back out of this binding.
                const owner =
                    ctx.getGraveyardCardOwner(value) ??
                    ctx.getExileCardOwner(value);
                if (owner !== undefined) {
                    bindSnapshot(ctx, name, {
                        type: "graveyard-card",
                        id: value,
                        playerId: owner,
                    });
                }
            }
        }
    }
    runEffectScript(ctx, effects);
}

// CR 608.2g (issue #1477) — play a card as PART OF this resolution: a "you
// may cast/play <card>" with no stated duration, which exists ONLY during
// the resolution of the ability that grants it. Reuses the resolve-time
// mini-cast (`SpellContext.castChosenSpell`, ADR 0037) and the
// interpreter's own suspend/resume seam. SELF-cast: actingPlayer ==
// controller == `player`. NO priority passes to the opponent between the
// offer and the inline cast — the Cast/Decline prompt and the cast card's
// own target/mode/X picks are resolve-time choices, not priority; normal
// priority resumes only once the parent ability finishes with the new
// spell on the stack (CR 608.2g). Timing / card-type restrictions are
// ignored: CR 117.1a / 302.1 / 307.1 grant their permissions to "a player
// WHO HAS PRIORITY", and this happens outside priority, so the effect
// itself is the permission — a creature or sorcery is effectively castable
// at instant speed, on either player's turn. Distinct from
// `grantCastFrom*` (which stamp a later-in-turn impulse window) — nothing
// is saved for later (Malcolm's Oracle ruling; Hideaway's too, #1961).
//
// The LAND branch (`includesLand`, issue #1961) is genuinely NARROWER, not
// instant-speed: playing a land is a SPECIAL ACTION (CR 116.2a) that
// consumes the drop even mid-resolution (CR 305.2a), can't happen on the
// opponent's turn (CR 305.3) and can't happen with the drop spent
// (CR 305.2b). See `getChosenLandPlayable`.
/** CR 701.38 (issue #2071) — collect one vote per player and bind the
 *  candidates with the most votes or tied for most (`tallyVotes`). The Op
 *  never acts on the winners; the Op after it does.
 *
 *  CR 701.38a — "each player, starting with a specified player and proceeding
 *  in turn order, chooses one of those choices": the specified player is the
 *  resolving controller ("Starting with you"), so the voters are the turn
 *  order rotated to begin there.
 *
 *  SUSPENDS once per voter, the `castDuringResolution` shape: every prompt is
 *  a `requestChoice` under its own choiceId keyed by this Op's checkpoint, so
 *  a re-walk after voter N answers reads votes 1..N back off
 *  `collectedChoices` and asks voter N+1 — no new resume mechanism. The
 *  candidate set is frozen at the first walk (CR 608.2h) under the same
 *  checkpoint, so every voter chooses among the same objects.
 *
 *  The candidates are NOT targets (CR 115.1) — `selectForEachMembers` sweeps
 *  the battlefield, so hexproof, shroud, protection and ward never remove
 *  one. The pick is a `choose-permanents` over an explicit `candidateIds`
 *  allow-list on every controller's battlefield: the submit validator, the
 *  board-click UI and the Bot's candidate generator already serve it.
 *
 *  A vote is PUBLIC: each prompt names the votes already cast, and the
 *  Pending Choice itself crosses `projectPublicState` unredacted to both
 *  viewers (issue #1977) — correct here precisely because nothing about a
 *  vote is hidden information. Do not "fix" that redaction for this Op. */
function runVote(ctx: SpellContext, op: OpOf<"vote">): OpOutcome {
    const pos = ctx.getScriptCheckpoint() ?? 0;
    const controller = resolvePlayerRef(ctx, "controller");
    if (controller === undefined) return; // CR 609.3 — nobody to start
    const order = ctx.apNapOrder();
    const start = Math.max(0, order.indexOf(controller));
    const voters = order.slice(start).concat(order.slice(0, start));

    const candidatesKey = `#vote:${pos}:candidates`;
    let candidateIds = ctx.recallChoice(candidatesKey);
    if (candidateIds === undefined) {
        candidateIds = selectForEachMembers(ctx, op.candidates);
        ctx.noteChoice(candidatesKey, candidateIds);
    }
    // CR 609.3 — nothing to vote for: no vote, the binding stays uncaptured
    // and every reader skips.
    if (candidateIds.length === 0) return;

    const votes: string[] = [];
    for (let index = 0; index < voters.length; index++) {
        const voter = voters[index];
        // Arena parity — one candidate is no decision, so no prompt.
        if (candidateIds.length === 1) {
            votes.push(candidateIds[0]);
            continue;
        }
        const cast = votes
            .map((id) => ctx.getCardName(id) ?? "a permanent")
            .join(", ");
        const picks = ctx.requestChoice({
            playerId: voter,
            choiceId: `vote:${pos}:${index}`,
            kind: "choose-permanents",
            zone: "battlefield",
            allControllers: true,
            candidateIds,
            count: 1,
            prompt:
                votes.length === 0
                    ? op.prompt
                    : `${op.prompt} Votes so far: ${cast}.`,
        });
        if (picks === undefined) return "suspend"; // enqueued — wait
        const vote = picks[0];
        if (vote !== undefined && candidateIds.includes(vote)) votes.push(vote);
    }
    ctx.noteChoice(op.bind, tallyVotes(votes));
}

function runCastDuringResolution(
    ctx: SpellContext,
    op: OpOf<"castDuringResolution">,
    /** CR 702.85a — cascade's "if the resulting spell's mana value is less than
     *  this spell's": the walk asked it of the card, each face answers alone. */
    faceManaValueBelow?: number
): OpOutcome {
    // Idempotent across a re-walk (CR 608.3 — a completed step never
    // re-runs): once the mini-cast has committed (or the Op has terminally
    // passed/declined), a LATER Op suspending would re-walk this Op; a
    // done-marker keyed under this Op's checkpoint short-circuits it so the
    // spell is never cast twice. Keyed on the pre-order checkpoint set by
    // `runOpList` right before dispatch (stable across replays).
    const pos = ctx.getScriptCheckpoint() ?? 0;
    const doneKey = `#castDuringResolution:${pos}`;
    if (ctx.recallChoice(doneKey) !== undefined) return;

    const playerId = resolvePlayerRef(ctx, op.player);
    if (playerId === undefined) return; // CR 608.2b — caster gone, skip

    // Records the terminal outcome exactly once: the internal done-marker
    // (short-circuits a re-walk, CR 608.3) AND — when the author asked for
    // one — the boolean OUTCOME binding a downstream `if` reads (issue
    // #1478, Chandra's "If you don't [cast it], …"). `cast` is true only
    // when a spell actually reached the stack; a decline, a silent pass, an
    // unmeetable cost, or an unpayable mana cost all read `false` (mirrors
    // `mayPay`'s `["yes"]`/`["no"]` boolean payload).
    const finish = (cast: boolean, marker: string) => {
        ctx.noteChoice(doneKey, [marker]);
        if (op.resultBind !== undefined) {
            ctx.noteChoice(op.resultBind, [cast ? MAYPAY_YES : "no"]);
        }
    };

    // Issue #2608 — "you may cast any number of spells from among <set>": a
    // loop of next-card picks over the bound set instead of one offer.
    if (
        op.anyNumber === true &&
        op.card !== undefined &&
        ("ref" in op.card || "targetedCards" in op.card)
    ) {
        const outcome = runCastAnyNumber(ctx, {
            playerId,
            card: op.card,
            sourceZone: op.source ?? "exile",
            free: op.free,
            asCopy: op.asCopy === true,
            totalManaValueAtMost: op.totalManaValueAtMost,
            pos,
        });
        if (outcome === "suspend") return "suspend";
        ctx.noteChoice(doneKey, ["done"]);
        return;
    }

    // Resolve the card to offer and its effective SOURCE zone. Three shapes:
    //  - `fromTopOfLibrary` (Chandra +1) — exile the top card
    //    of the caster's library UNCONDITIONALLY as the first thing the Op
    //    does (CR 608.2g), then offer that exiled card; a decline / can't-
    //    pay leaves it in exile. The exiled id is persisted under the Op's
    //    checkpoint so a suspend/resume re-walk reuses it rather than
    //    exiling a second card (CR 608.3).
    //  - `card` as a bare picks ref + `source` (Malcolm) — a
    //    card an earlier Op in the SAME script bound, played from its
    //    graveyard/exile source.
    //  - `card` as `{ exiledWithSource: true }` (CR 607 LINKED
    //    abilities — Hideaway's "you may play the exiled card"): the card
    //    THIS ability's own source permanent exiled and stamped via
    //    `linkExileToSource`, read back through `getCardsExiledWith`. No
    //    binding can name it, because the exiling ability and the play
    //    ability are two SEPARATE abilities resolving at different times and
    //    a `bind` cannot span two resolutions — the CR 607 link IS the
    //    identity. Always from exile. Hideaway links exactly one card; a
    //    source that linked several offers the first (the Oracle text says
    //    "THE exiled card", singular).
    let cardInstanceId: string | undefined;
    let sourceZone: "graveyard" | "exile" | "hand";
    if (op.fromTopOfLibrary) {
        sourceZone = "exile";
        const exiledKey = `#cdrExiled:${pos}`;
        const recalled = ctx.recallChoice(exiledKey);
        if (recalled !== undefined) {
            cardInstanceId = recalled[0];
        } else {
            const topId = ctx.peekLibraryTop(playerId, 1)[0];
            if (topId === undefined) {
                finish(false, "pass"); // empty library — nothing to exile
                return;
            }
            ctx.moveCardById(playerId, topId, "library", "exile");
            ctx.noteChoice(exiledKey, [topId]);
            cardInstanceId = topId;
        }
    } else if (op.card !== undefined && "exiledWithSource" in op.card) {
        sourceZone = "exile";
        cardInstanceId = ctx.getCardsExiledWith(ctx.sourceInstanceId)[0]?.id;
    } else if (op.card !== undefined && "thisCard" in op.card) {
        //  - `{ thisCard: true }` (CR 702.62a — Suspend's "you may play IT"):
        //    the ability's own source card, in the zone the ability functions
        //    from. A card that has left that zone is a new object (CR 400.7)
        //    the zone-scoped cast below no longer finds — a silent pass.
        sourceZone = op.source ?? "exile";
        cardInstanceId = ctx.sourceInstanceId;
    } else if (op.card !== undefined && "target" in op.card) {
        //  - `{ target: n }` (CR 115.1) — an announced graveyard card ("you
        //    may cast target instant card from your graveyard"). CR 608.2b:
        //    a slot that no longer holds a graveyard card names nothing — a
        //    silent pass, as is a card that has left `source` below.
        sourceZone = op.source ?? "graveyard";
        const selection = resolveTargetRef(ctx, op.card);
        cardInstanceId =
            selection?.type === "graveyard-card" ? selection.id : undefined;
    } else if (op.card !== undefined && "ref" in op.card) {
        sourceZone = op.source ?? "exile";
        const ids = resolvePicks(ctx, op.card);
        cardInstanceId = ids && ids.length > 0 ? ids[0] : undefined;
    } else {
        sourceZone = op.source ?? "exile";
        cardInstanceId = undefined;
    }

    // Silent pass (CR 608.2b): the selector resolved to nothing — the
    // binding was never captured, or the CR 607 source linked nothing.
    if (cardInstanceId === undefined) {
        finish(false, "pass");
        return;
    }

    // CR 406.3 — ONE offer shape for the whole Op when it can reach a land:
    // the prompt and the option labels must not differ between the land
    // branch and the cast branch, or the mere wording discloses the hidden
    // card's type to the opponent (`pendingChoices` is projected unredacted
    // and the non-chooser's client renders `prompt` verbatim).
    const offerOptions = op.includesLand
        ? PLAY_DECLINE_OPTIONS
        : CAST_DECLINE_OPTIONS;
    const offerVerb = op.includesLand ? "play" : "cast";

    // The card the offer is ABOUT, shown as an image above the question
    // (issue #3413). A prompt that says "the card" and pins nothing is the
    // dialog asking about something the player cannot see — acute for cascade
    // (CR 702.85a), whose pile is face up in the exile zone both players are
    // already looking at.
    //
    // CR 406.3 is the whole reason this is DERIVED and not a parameter: the
    // PendingChoice crosses the wire UNREDACTED, so pinning the id tells the
    // opponent which card it is exactly as naming it in `prompt` would, and a
    // HIDEAWAY card is exiled face down and visible to its controller alone.
    // `getPublicCardIdentity` answers off the card's own state and fails
    // closed — it hands back an id ONLY for a card already public — so the
    // face-down branch pins nothing without anyone having to remember to pass
    // a flag, and the two branches keep the byte-identical prompt and option
    // list the same rule already demands.
    const subjectCardId = ctx.getPublicCardIdentity(
        playerId,
        cardInstanceId,
        sourceZone
    );

    // CR 709.3 / 712.8b / 716.3 — the faces this cast can announce. An
    // alternative cost (a card's own miracle, CR 702.94a) is an ability of the
    // printed card, which no other face has (CR 712.8c), so it offers none.
    // CR 406.3b — "if that spell's mana value is N or less" is a quality of
    // the RESULTING spell: each face answers it alone, the printed one below.
    const manaValueBelow =
        op.manaValueAtMost === undefined
            ? faceManaValueBelow
            : Math.min(
                  faceManaValueBelow ?? Number.POSITIVE_INFINITY,
                  op.manaValueAtMost + 1
              );
    // CR 118.9 — a discard "rather than paying its mana cost" is the resolving
    // effect's own cost, so it leaves no mana to pay (`{}`, which a cost
    // increase still raises, CR 118.9d) and reaches every face.
    const discardCount = op.alternativeDiscard;
    const alternativeCost =
        discardCount !== undefined ? {} : op.alternativeCost;
    const discardPayable =
        discardCount === undefined ||
        ctx.getHandIds(playerId).filter((id) => id !== cardInstanceId).length >=
            discardCount;
    const faces =
        op.alternativeCost === undefined && discardPayable
            ? ctx.getCastFaceOptions(playerId, cardInstanceId, sourceZone, {
                  free: op.free,
                  manaValueBelow,
                  spellTypes: op.spellTypes,
                  alternativeCost,
              })
            : [];
    // CR 709.3a / 712.8c / 716.3a — a permission naming spell types asks the
    // printed face too, by its own types; one naming a mana value, by its own.
    const printedCastable = ctx.getChosenCardCastable(
        playerId,
        cardInstanceId,
        sourceZone,
        undefined,
        op.spellTypes,
        op.manaValueAtMost
    );
    // CR 406.3 — face rows are the offer's only for a card already public: the
    // options cross the wire unredacted, and a row on a hidden card would name
    // it. A hidden card keeps the byte-identical offer and asks once accepted.
    const offerFaces = subjectCardId !== undefined ? faces : [];
    const [acceptRow, declineRow] = offerOptions;
    // Issue #9982 — a printed cast no payment / target can complete is not
    // offered: "Cast" there resolved silently as a decline. Asked of a PUBLIC
    // card of a "cast" grant only: an `includesLand` offer stays byte-identical
    // whatever the card (CR 406.3), and a hidden card is never named or judged.
    const blockReason =
        !op.includesLand && subjectCardId !== undefined && printedCastable
            ? discardPayable
                ? ctx.getCastBlockReason(playerId, cardInstanceId, sourceZone, {
                      free: op.free,
                      alternativeCost,
                  })
                : "cost"
            : undefined;
    const options =
        blockReason !== undefined
            ? offerFaces.concat([declineRow])
            : offerFaces.length === 0
              ? offerOptions
              : [
                    // An `includesLand` grant keeps its accept row whatever the
                    // printed cast's legality, for the land branch below.
                    ...(printedCastable || op.includesLand
                        ? [
                              {
                                  ...acceptRow,
                                  label: `${acceptRow.label} ${ctx.getCardName(cardInstanceId) ?? "the card"}`,
                              },
                          ]
                        : []),
                    ...offerFaces,
                    declineRow,
                ];
    const offerPrompt = castOfferPrompt(
        offerVerb,
        // CR 406.3 — an `includesLand` offer is keyed to the GRANT alone (its
        // prompt is byte-identical whatever the card), so it never names it.
        subjectCardId !== undefined && !op.includesLand
            ? ctx.getCardName(cardInstanceId)
            : undefined,
        // A face row still on offer is something to cast: no "can't" line then.
        offerFaces.length === 0 ? blockReason : undefined
    );
    const offer = {
        options,
        prompt: offerPrompt,
        ...(subjectCardId !== undefined ? { subjectCardId } : {}),
    };

    // CR 116.2a / 305.9 — a LAND is PLAYED, never cast. `includesLand` is
    // set only by a grant whose Oracle text says "play" (Hideaway); without
    // it a land silently passes, which is the official Malcolm land ruling
    // and stays the default for every "cast" grant. A land+other-type card
    // can only be played as a land (CR 305.9), so the land dispatch below
    // wins first once accepted.
    //
    // CR 406.3 (issue #1982) — an `includesLand` grant raises ONE offer
    // whenever the linked card exists, full stop: NEITHER `getChosenLandPlayable`
    // (land legality — CR 305.3 turn, 305.2b drop, CR 614 lock) NOR
    // `getChosenCardCastable` (nonland castability — CR 601.3a) gates the
    // offer itself anymore for this shape. Gating on ANY legality check is
    // itself the leak once the wording is byte-identical (`OFFER_PROMPT`):
    // presence must not tell the opponent "land" from "nonland", or
    // "castable" from "prohibited right now". Every legality question is
    // deferred to AFTER the decision, dispatched by type below. A grant
    // WITHOUT `includesLand` (Malcolm, Chandra) keeps the pre-existing
    // behaviour — its source card is never hidden (CR607-linked exile is
    // Hideaway's alone), so gating its offer on castability leaks nothing.
    let decision: string | undefined;
    if (op.includesLand) {
        decision = ctx.requestOptionChoice({
            playerId,
            choiceId: CAST_DURING_RESOLUTION_OFFER_ID,
            ...offer,
        });
        if (decision === undefined) return "suspend"; // enqueued — wait
    } else {
        // Silent pass (CR 608.2b / the Malcolm land ruling): the card is no
        // longer in the source zone, or it's a land a "cast"-only grant
        // can't reach. No prompt is offered at all; the ability finishes
        // silently and the resolution completes cleanly.
        if (!printedCastable && faces.length === 0) {
            finish(false, "pass");
            return;
        }
        // "you may cast" — a Cast / Decline `option-pick`, a resolve-time
        // choice routed to the caster (CR 608.2g: NOT priority, the
        // opponent cannot act here). Reuses the existing suspend/resume
        // seam.
        decision = ctx.requestOptionChoice({
            playerId,
            choiceId: CAST_DURING_RESOLUTION_OFFER_ID,
            ...offer,
        });
        if (decision === undefined) return "suspend"; // enqueued — wait
    }
    const announcedInOffer = offerFaces.some((f) => f.id === decision);
    if (decision !== "cast" && !announcedInOffer) {
        // Declined — the card stays in its source zone (still face down if
        // it was), nothing enters/is cast, and no later-in-turn window is
        // stamped: the CR 608.2g permission dies with this resolution.
        finish(false, "decline");
        return;
    }

    if (
        decision === "cast" &&
        op.includesLand &&
        ctx.getChosenCardIsLand(playerId, cardInstanceId, sourceZone)
    ) {
        // The decoy's other half: "cast"/"play" was picked, but the land may
        // still be UNPLAYABLE right now (CR 305.3 wrong turn, CR 305.2b drop
        // spent, CR 614 lock) — legality was never checked before the offer,
        // only the type. `playLandForPlayer` re-checks CR 305.3 itself; this
        // up-front gate additionally lets the Op report "pass" rather than a
        // failed play.
        if (!ctx.getChosenLandPlayable(playerId, cardInstanceId, sourceZone)) {
            finish(false, "pass");
            return;
        }
        // CR 305.2a — the land enters through the canonical play-land
        // transition and CONSUMES the player's land drop.
        const played = ctx.playLandForPlayer(playerId, cardInstanceId, {
            sourceZone,
        });
        finish(played, played ? "cast" : "pass");
        return;
    }

    // The nonland twin of the land recheck above, ONLY reachable for an
    // `includesLand` grant (the `!op.includesLand` path already checked
    // castability before ever offering, so this is always true there).
    // "Cast" was picked on a card that may itself be uncastable right now
    // (CR 601.3a — its own condition, a "can't cast" lock) — deferred the
    // same way the land branch defers CR 305, so presence never told the
    // two apart.
    if (op.includesLand && !printedCastable && faces.length === 0) {
        finish(false, "pass");
        return;
    }

    // CR 709.3 / 712.8b / 716.3 — the face announced in the offer, or asked
    // now for a hidden card's accepted offer and for an accept row whose printed
    // cast is not legal.
    let faceId = announcedInOffer ? decision : undefined;
    if (
        decision === "cast" &&
        faces.length > 0 &&
        (subjectCardId === undefined || !printedCastable)
    ) {
        const face = ctx.requestCastFace({
            chooserId: playerId,
            casterId: playerId,
            cardInstanceId,
            sourceZone,
            choiceId: "cdr:face",
            free: op.free,
            spellTypes: op.spellTypes,
            alternativeCost,
        });
        if (face === undefined) return "suspend";
        if (!face.cast) {
            finish(false, "pass");
            return;
        }
        faceId = face.alternativeCostId;
    }

    // CR 707.12 / 112.2a — the copy is created in the card's zone once the offer
    // is accepted, and the checkpoint reuses it across this Op's own suspends.
    let castInstanceId = cardInstanceId;
    if (op.asCopy === true) {
        const copyKey = `#cdrCopy:${pos}`;
        const copyId =
            ctx.recallChoice(copyKey)?.[0] ??
            ctx.createCardCopyInExile(playerId, cardInstanceId);
        if (copyId === undefined) {
            finish(false, "pass");
            return;
        }
        ctx.noteChoice(copyKey, [copyId]);
        castInstanceId = copyId;
    }

    // CR 614.1a — the rider follows the spell actually cast: scoped to spell
    // types, it asks the announced face (`faceId`, omitted = the printed cast).
    const exilesOnResolve =
        op.exilesOnResolve === true &&
        (op.exilesOnResolveForTypes === undefined ||
            ctx
                .getCastFaceTypes(playerId, cardInstanceId, sourceZone, faceId)
                .some((t) => op.exilesOnResolveForTypes?.includes(t)));
    switch (
        castPickedCard(
            ctx,
            playerId,
            castInstanceId,
            sourceZone,
            op.free,
            "",
            alternativeCost,
            faceId,
            exilesOnResolve,
            op.hasteUntilControlLost === true,
            discardCount
        )
    ) {
        case "suspend":
            return "suspend";
        case "cast":
            finish(true, "cast");
            return;
        case "pass":
            finish(false, "pass");
            return;
        case "abort":
            return;
    }
}

/** The option id that ends a {@link runCastAnyNumber} loop. A card instance
 *  id is never this string. */
const CAST_ANY_NUMBER_STOP = "stop";

/** CR 608.2g (issue #2608) — "you may cast any number of spells from among
 *  <set>" (Etali, Primal Conqueror). The caster is asked, one card at a time,
 *  which still-castable member to cast NEXT, or to stop: zero, some or all,
 *  in the order they choose, each cast during the resolution with no priority
 *  in between (the resolution "may include casting other spells this way").
 *
 *  Each pick runs {@link castPickedCard}, the one per-card cast path, under
 *  its own step suffix. A card it refuses (no legal target, an unmeetable
 *  additional cost, an unpayable cost) is not cast and the loop goes on with
 *  the others; a card no longer in its zone or no longer castable (CR 601.3a)
 *  drops out of the offer. Whatever is not cast stays where it is — the
 *  permission dies with this resolution.
 *
 *  SUSPENDS on every pick: the bound set is frozen under the Op's checkpoint
 *  at first entry, and each finished step is recorded, so a re-walk replays
 *  finished steps from the record and never casts a card twice (CR 608.3). */
function runCastAnyNumber(
    ctx: SpellContext,
    args: {
        playerId: string;
        card: { ref: string } | { targetedCards: true };
        sourceZone: "graveyard" | "exile" | "hand";
        free: boolean | undefined;
        /** CR 707.12 — each pick casts a COPY made in exile at that moment. */
        asCopy: boolean;
        /** CR 202.3 — "total mana value N or less": the spells cast so far
         *  plus the next must not add up to more than this. */
        totalManaValueAtMost: number | undefined;
        pos: number;
    }
): OpOutcome {
    const { playerId, sourceZone, free, pos, asCopy } = args;
    const cap = args.totalManaValueAtMost;
    let spent = 0;
    const setKey = `#cdrAnySet:${pos}`;
    let set = ctx.recallChoice(setKey);
    if (set === undefined) {
        set =
            "ref" in args.card
                ? (resolvePicks(ctx, args.card) ?? [])
                : // CR 601.2c — the graveyard cards the ability announced.
                  Array.from(
                      new Set(
                          ctx.targets.flatMap((t) =>
                              t?.type === "graveyard-card" ? [t.id] : []
                          )
                      )
                  );
        ctx.noteChoice(setKey, set);
    }
    const handled = new Set<string>();
    for (let k = 0; ; k++) {
        const stepKey = `#cdrAnyStep:${pos}:${k}`;
        const finishedStep = ctx.recallChoice(stepKey);
        const finished = finishedStep?.[0];
        if (finished !== undefined) {
            handled.add(finished);
            spent += Number(finishedStep?.[1] ?? 0);
            continue;
        }
        // CR 202.3 — a card is still on offer only while some face of it fits
        // under what is left of the total.
        const below = cap === undefined ? undefined : cap - spent + 1;
        const remaining = set.filter((id) => {
            if (handled.has(id)) return false;
            const printedFits =
                ctx.getChosenCardCastable(playerId, id, sourceZone) &&
                (below === undefined ||
                    ctx.getCastFaceManaValue(
                        playerId,
                        id,
                        sourceZone,
                        undefined
                    ) < below);
            return (
                printedFits ||
                ctx.getCastFaceOptions(playerId, id, sourceZone, {
                    free,
                    manaValueBelow: below,
                }).length > 0
            );
        });
        if (remaining.length === 0) return undefined;
        const pick = ctx.requestOptionChoice({
            playerId,
            choiceId: `cdr:any:${pos}:${k}`,
            options: remaining
                .map((id) => ({
                    id,
                    label: ctx.getCardName(id) ?? "Card",
                }))
                .concat([{ id: CAST_ANY_NUMBER_STOP, label: "Stop casting" }]),
            prompt: free
                ? "You may cast any number of these spells without paying their mana costs. Choose the next one, or stop."
                : "You may cast any number of these spells. Choose the next one, or stop.",
        });
        if (pick === undefined) return "suspend";
        if (!remaining.includes(pick)) return undefined; // stop
        // CR 709.3 / 712.8b / 716.3 — the rows above name cards; which face of
        // the picked one is cast is its own announcement.
        const face = ctx.requestCastFace({
            chooserId: playerId,
            casterId: playerId,
            cardInstanceId: pick,
            sourceZone,
            choiceId: `cdr:face:${pos}:${k}`,
            free,
            manaValueBelow: below,
        });
        if (face === undefined) return "suspend";
        // CR 707.12 / 112.2a — the copy is made in the card's zone once the
        // card is picked; a re-walk reuses it rather than copying again.
        let castId = pick;
        if (asCopy) {
            const copyKey = `#cdrAnyCopy:${pos}:${k}`;
            const copyId =
                ctx.recallChoice(copyKey)?.[0] ??
                ctx.createCardCopyInExile(playerId, pick);
            if (copyId === undefined) {
                ctx.noteChoice(stepKey, [pick, "0"]);
                handled.add(pick);
                continue;
            }
            ctx.noteChoice(copyKey, [copyId]);
            castId = copyId;
        }
        // Read before the cast: a card that was cast itself has left its zone.
        const faceValue = ctx.getCastFaceManaValue(
            playerId,
            pick,
            sourceZone,
            face.alternativeCostId
        );
        const outcome = castPickedCard(
            ctx,
            playerId,
            castId,
            sourceZone,
            free,
            `:${pos}:${k}`,
            undefined,
            face.alternativeCostId
        );
        if (outcome === "suspend") return "suspend";
        const cost = outcome === "cast" ? faceValue : 0;
        ctx.noteChoice(stepKey, [pick, String(cost)]);
        spent += cost;
        handled.add(pick);
    }
}

/** The outcome of {@link castPickedCard}: `"suspend"` (a pick is pending),
 *  `"cast"` (the spell reached the stack), `"pass"` (the card is not cast —
 *  an unmeetable additional cost, no legal target, an unpayable mana cost),
 *  or `"abort"` (an answer that no longer fits, CR 608.2b, recorded as no
 *  terminal outcome — the single-card shape's long-standing behaviour). */
type PickedCastOutcome = "suspend" | "cast" | "pass" | "abort";

/** CR 608.2g / 601.2a–i — cast ONE already-chosen card during a resolution:
 *  its mode (CR 700.2c), X (CR 107.3), sacrifice additional cost (CR 118.8),
 *  targets (CR 601.2c), then the commit through `castChosenSpell`. The ONE
 *  execution path for every resolve-time cast (ADR 0045): the single-card
 *  offer, cascade and the "any number" loop (issue #2608) all end here.
 *
 *  `idSuffix` keeps one call's picks apart from another's: `recallChoice`
 *  returns the first stored key whose suffix matches, so two cards cast in
 *  one resolution must not both ask `cdr:mode`. The single-card shape passes
 *  `""` (its ids unchanged). */
function castPickedCard(
    ctx: SpellContext,
    playerId: string,
    cardInstanceId: string,
    sourceZone: "graveyard" | "exile" | "hand",
    free: boolean | undefined,
    idSuffix: string,
    alternativeCost?: ManaCost,
    /** CR 709.3 / 712.8b / 716.3 — the announced face; every question below
     *  is asked of that subject alone. Omitted = the printed cast. */
    faceId?: string,
    /** CR 614.1a — the Op's "exile it instead" rider. */
    exilesOnResolve?: boolean,
    /** CR 702.62a — the Op's Suspend haste rider. */
    hasteUntilControlLost?: boolean,
    /** CR 118.9 — cards the caster discards rather than paying the mana cost. */
    alternativeDiscard?: number
): PickedCastOutcome {
    // MODE (CR 700.2c) — a modal card's chosen mode drives its targeting
    // (CR 700.2d). Non-modal cards skip this.
    const modes = ctx.getCardModes(playerId, cardInstanceId, faceId, {
        free,
        alternativeCost,
    });
    let chosenModeId: string | undefined;
    if (modes.length > 0) {
        const pickedMode = ctx.requestOptionChoice({
            playerId,
            choiceId: `cdr:mode${idSuffix}`,
            options: modes,
            prompt: "Choose a mode for the card you are casting.",
        });
        if (pickedMode === undefined) return "suspend";
        chosenModeId = pickedMode;
    }

    // X (CR 107.3) — only for a cast paying the PRINTED cost. A free cast
    // waives the mana cost, so X in that waived cost is 0 (CR 107.3b) — no
    // prompt; an alternative cost (CR 118.9) replaces the printed cost, so
    // the printed {X} is not what is paid either.
    let chosenX: number | undefined;
    if (
        !free &&
        alternativeCost === undefined &&
        ctx.cardHasXCost(playerId, cardInstanceId, faceId)
    ) {
        const maxX = ctx.getMaxAffordableX(
            playerId,
            cardInstanceId,
            chosenModeId,
            faceId
        );
        const xOptions = Array.from({ length: maxX + 1 }, (_, n) => ({
            id: String(n),
            label: `X = ${n}`,
        }));
        const pickedX = ctx.requestOptionChoice({
            playerId,
            choiceId: `cdr:x${idSuffix}`,
            options: xOptions,
            prompt: "Choose the value of X.",
        });
        if (pickedX === undefined) return "suspend";
        chosenX = Number(pickedX);
    }

    // ADDITIONAL COST — sacrifice (CR 118.8). Applies even to a free cast
    // (only the mana cost is waived). No matching permanent => the cost is
    // unmeetable, the card is NOT cast ("if able").
    // Issue #3808 — the cost's COUNT rides with its filter, so a card whose
    // additional cost is "sacrifice five lands" is not cast here for one.
    const sacrificeCost = ctx.getCardSacrificeCost(
        playerId,
        cardInstanceId,
        faceId
    );
    let additionalSacrificeIds: string[] | undefined;
    if (sacrificeCost) {
        const candidateIds = ctx.getBattlefieldIds(
            playerId,
            sacrificeCost.filter
        );
        if (candidateIds.length < sacrificeCost.count) {
            return "pass"; // unmeetable — not cast
        }
        const pickedSac = ctx.requestChoice({
            playerId,
            choiceId: `cdr:sacrifice${idSuffix}`,
            kind: "choose-permanents",
            zone: "battlefield",
            zoneOwnerId: playerId,
            filter: sacrificeCost.filter,
            candidateIds,
            count: sacrificeCost.count,
            prompt:
                sacrificeCost.count === 1
                    ? "Choose a permanent to sacrifice."
                    : `Choose ${sacrificeCost.count} permanents to sacrifice.`,
        });
        if (pickedSac === undefined) return "suspend";
        if (pickedSac.length !== sacrificeCost.count) return "abort";
        additionalSacrificeIds = pickedSac;
    }

    // TARGETS (CR 601.2c) — the caster announces every target the cast card
    // requires, group by group (the chosen mode's requirement for a modal
    // card, CR 700.2c), from the candidate set a normal cast offers (issue
    // #9536 — a single `count: 1` pick cast "two target creatures" with one).
    // A required target with no legal choice => the card is NOT cast ("if
    // able").
    const announced = announceResolveTimeCastTargets(ctx, {
        chooserId: playerId,
        casterId: playerId,
        cardInstanceId,
        modeId: chosenModeId,
        alternativeCostId: faceId,
        chosenX,
        choiceId: `cdr:target${idSuffix}`,
        subject: "the card you are casting",
    });
    if (announced === "suspend") return "suspend";
    if (announced === "abort") return "abort";
    if (announced === "unfillable") return "pass"; // no legal target — not cast
    const chosenTargets: TargetSelection[] | undefined =
        announced.length > 0 ? announced : undefined;

    // DISCARD (CR 118.9 / 601.2h) — costs are paid after the targets are
    // announced. WHICH cards is the caster's choice, asked only when real.
    let alternativeDiscardIds: string[] | undefined;
    if (alternativeDiscard !== undefined) {
        const candidateIds = ctx
            .getHandIds(playerId)
            .filter((id) => id !== cardInstanceId);
        if (candidateIds.length < alternativeDiscard) return "pass";
        const picked =
            candidateIds.length === alternativeDiscard
                ? candidateIds
                : ctx.requestChoice({
                      playerId,
                      choiceId: `cdr:discard${idSuffix}`,
                      kind: "discard-hand",
                      zone: "hand",
                      candidateIds,
                      count: alternativeDiscard,
                      prompt:
                          alternativeDiscard === 1
                              ? "Choose a card to discard to cast the spell."
                              : `Choose ${alternativeDiscard} cards to discard to cast the spell.`,
                  });
        if (picked === undefined) return "suspend";
        if (picked.length !== alternativeDiscard) return "abort";
        alternativeDiscardIds = picked;
    }

    // Commit the mini-cast. Self-cast: actingPlayerId == playerId. The
    // spell is spliced onto the stack just BELOW the resolving ability
    // (`castChosenSpell`) so it becomes the new top and resolves next —
    // with NO priority in between (CR 608.2f). `free` waives the mana cost
    // (Malcolm), `sourceZone` is the zone it is cast from. The boolean
    // return (issue #1478) is `false` when the normal mana cost is
    // unpayable (CR 117.3 / 601.2g) — the card stays in its source zone and
    // the outcome binding reads "not cast" so a downstream `if not $cast`
    // fires (Chandra's 2 damage to each opponent).
    const cast = ctx.castChosenSpell(playerId, cardInstanceId, playerId, {
        targets: chosenTargets,
        chosenX,
        chosenModeIds: chosenModeId ? [chosenModeId] : undefined,
        additionalSacrificeIds,
        sourceZone,
        free,
        ...(alternativeCost !== undefined ? { alternativeCost } : {}),
        ...(alternativeDiscardIds ? { alternativeDiscardIds } : {}),
        ...(faceId !== undefined ? { alternativeCostId: faceId } : {}),
        ...(exilesOnResolve ? { exilesOnResolve: true } : {}),
        ...(hasteUntilControlLost ? { hasteUntilControlLost: true } : {}),
    });
    return cast ? "cast" : "pass";
}
