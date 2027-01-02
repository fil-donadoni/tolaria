// Effect Script static validator (ADR 0045 / ADR 0046, issues #800 / #802).
// Validates a card's `effects[]` WITHOUT executing it:
//
//   1. shape / schema — every entry is a plain object with a string `op`
//      and exactly the fields that Op's schema requires (unknown extra keys
//      are rejected: the grammar is frozen, ADR 0045);
//   2. vocabulary — every `op` name must be registered in the Mechanics
//      Registry's `EFFECT_OP_REGISTRY` (the single name authority);
//   3. mutual exclusivity — `effects[]` may not coexist with `resolve`,
//      `resolveSteps`, `effect` or `modes` on the same effect site;
//   4. JSON purity — the script must survive a `JSON.stringify` round-trip
//      unchanged (ADR 0046: every DSL-only card is a DB row waiting to
//      happen), which rules out functions, RegExp, undefined, NaN, etc.;
//   5. static ref-check (#802) — every `{ ref: "$x.prop" }` must name a
//      binding declared by an EARLIER Op's `bind`, and `prop` must be a
//      supported property path for its position (numeric contexts read
//      power/toughness; player contexts read controller). A dangling binding
//      or an unknown property path fails the catalogue sweep before any test
//      runs — the same class of guard as `serialize.test.ts` drift.
//
// The catalogue-wide sweep test (`convex/cards/__tests__/effectScripts.test.ts`)
// runs this over every registered CardDefinition, so a schema violation, an
// invented Op name or a dangling ref fails CI before any game ever loads the
// card.

import type {
    CardDefinition,
    ExpandedCardDefinition,
    DelayedTriggerTiming,
    EffectChoiceCount,
    EffectChoiceKind,
    EffectOp,
    EffectValue,
    TokenTriggeredAbility,
    TokenTriggeredEventKind,
} from "../../cards/types";
import {
    CARD_TYPES,
    isChoiceCountRange,
    PERMANENT_TYPES,
    PLAYER_COUNTER_KINDS,
} from "../../cards/types";
import { isTokenStaticEffectKey } from "../../cards/tokenStaticEffects";
import {
    EFFECT_OP_REGISTRY,
    TARGET_INFORMATION_READS,
    getEventFieldRow,
    isRegisteredEffectOp,
} from "../../cards/mechanicsRegistry";
import type {
    TargetInformationRead,
    TargetZone,
} from "../../cards/mechanicsRegistry";
import type { EventFieldRow } from "../../cards/eventFields";
import { UNTIL_NEXT_TURN_ATTACK_WATCHES } from "../attackWatch";
import { delayedHeadEvents } from "../delayedTriggerHead";
import type { ManaRestriction } from "../types";
import { activationConditionErrors } from "../activationPrecondition";
import {
    CREATURE_SUBTYPES,
    LAND_SUBTYPES,
} from "../../oracle/grammar/shared/subtypes";
import {
    isReservedTargetBinding,
    parseSnapshotNameRef,
    parseTargetNameRef,
    parseTargetStatRef,
    SOURCE_CHOSEN_SUBTYPE_REF,
    SOURCE_CAST_NUMBER_REFS,
    SOURCE_CHOSEN_X_ON_CAST_REF,
    SOURCE_MANA_SPENT_ON_CAST_REF,
    readsSourceManaSpentOnCast,
} from "./targetRef";
import { SCRIPT_HOST_FIELDS } from "../ai/effectOpChildren";
import type { BindingFieldName } from "./bindingFields";
import { isManaAbilityEffectOp } from "./manaAbilityEffectOps";
import { isSimultaneousPlayerMayPayBody } from "./simultaneousPlayers";
import { HEXPROOF_KEYWORD, parseHexproofQuality } from "../hexproofQuality";

/** The slice of CardDefinition the validator reads — kept narrow so tests
 *  can validate synthetic shapes without building a full definition.
 *  `aiEffects` (PRD #1423, issue #1431) is included so `validateAiEffectsScript`
 *  below can read it from the same host shape (issue #1514). */
export type EffectScriptHost = Pick<
    CardDefinition,
    | "id"
    | "name"
    | "effects"
    | "resolve"
    | "resolveSteps"
    | "effect"
    | "modes"
    | "aiEffects"
    | "entersWith"
> &
    // CR 300.1 permanent types (issue #1097) — read ONLY by the
    // exileSelf/shuffleSelfIntoLibrary permanent-spell gate below; every
    // other check in this module is type-agnostic. Optional (unlike
    // `CardDefinition.types` itself, which is required) so synthetic test
    // hosts (`host()` in `validate.test.ts`) that omit it are unaffected — an
    // absent `types` simply skips that one gate.
    Partial<Pick<CardDefinition, "types">> &
    // CR 611.2c (issue #3379) — read ONLY by `grantPayloadErrors`: the
    // granted templates and every site that can grant one. Optional for the
    // same reason `types` is.
    Partial<
        Pick<
            ExpandedCardDefinition,
            | "triggeredGrantTemplates"
            | "triggeredAbilities"
            | "activatedAbilities"
            | "staticEffects"
        >
    > &
    // CR 702.96 (issue #3215) — read ONLY by the Overload slot-reference gate
    // below. Optional for the same reason `types` is: a synthetic test host
    // that omits it simply skips that one check.
    Partial<Pick<CardDefinition, "overload">> &
    // Issue #7211 — read ONLY by the `colorsSpentToCast` gate below: the
    // value reads a record the engine takes only for a card that opts in.
    Partial<Pick<CardDefinition, "noteManaSpent">> &
    // Issue #10978 — read ONLY by the battlefield `moveZone` gate
    // (`battlefieldMoveZoneSkipErrors`): the announced groups' zones decide
    // which destinations the executor can take a slot to.
    Partial<
        Pick<
            CardDefinition,
            "targetRequirement" | "additionalTargetRequirements"
        >
    >;

/** Field schema for one Op: required fields (each must be present and valid)
 *  plus optional fields (validated only when present). Any field NOT listed
 *  in either set (besides `op`) is rejected as unknown — the grammar is
 *  frozen (ADR 0045). */
interface OpSchema {
    required: Record<string, (value: unknown) => boolean>;
    optional?: Record<string, (value: unknown) => boolean>;
    /** Cross-field rules that a per-field checker cannot express (e.g. the
     *  choice Op's `filter` is only valid with `zone: "battlefield"`). Runs
     *  after the per-field pass; returns human-readable error suffixes. */
    check?: (entry: Record<string, unknown>) => string[];
}

/** Issue #4448 — `OP_SCHEMAS` is typed against the `EffectOp` union, so
 *  `check:ts` reds on an Op with no row, a union field the row never names,
 *  and a row field the union does not have. A field is REQUIRED when every
 *  variant of the Op declares it non-optional, OPTIONAL when any variant
 *  declares it at all; `op` itself is never a schema field. An Op with no
 *  optional field may not carry an `optional` map. */
type FieldCheck = (value: unknown) => boolean;

/** Issue #4451 — a field's KIND is declared on its schema predicate, once, and
 *  every reader that needs "which fields are amounts / binding declarations /
 *  of which binding family" derives it from `OP_SCHEMAS` (the section after
 *  `SCHEMA_OP_NAMES`) instead of keeping its own list.
 *
 *  An AMOUNT predicate validates an `EffectValue` (CR 107.1); its
 *  `innerAmounts` name the amount fields INSIDE a value it admits (the signed
 *  grammar's `negate`). Tagged on the predicate function itself, so every
 *  schema field using it is an amount with no per-row edit. */
interface AmountCheck extends FieldCheck {
    readonly fieldKind: "amount";
    readonly innerAmounts?: readonly string[];
}
/** A predicate for a COMPOUND value that is not itself an amount but holds
 *  amount fields — `mayPay`'s dynamic `cost`, an `if` comparison's operands. */
interface AmountHostCheck extends FieldCheck {
    readonly fieldKind: "amountHost";
    readonly innerAmounts: readonly string[];
}
/** A predicate for a field that DECLARES a binding (ADR 0045 `bind`), with the
 *  family the declared name belongs to. The family is per Op AND per field
 *  (`mill.bind` is a snapshot, `mill.bindAll` picks), so it is written on the
 *  row, through {@link bindingDeclaration}, which cannot be called without it.
 *  `scopedTo` names the sibling script field the binding is visible in, and
 *  only there (`divideIntoPiles`'s pile bindings, ADR 0053); absent, the name
 *  is visible to every LATER Op of the declaring list. */
interface BindingDeclarationCheck extends FieldCheck {
    readonly fieldKind: "bindingDeclaration";
    readonly binding: BindingKind;
    readonly scopedTo?: string;
}
/** A predicate for a value that owns its OWN scripts — a token card spec,
 *  whose abilities are re-entered and checked in their own scope. */
interface ScriptScopeCheck extends FieldCheck {
    readonly fieldKind: "scriptScope";
}
type TaggedFieldCheck =
    | AmountCheck
    | AmountHostCheck
    | BindingDeclarationCheck
    | ScriptScopeCheck;

/** The type a field has across every variant of one Op. */
type OpFieldType<U, P> = U extends unknown
    ? P extends keyof U
        ? U[P]
        : never
    : never;
/** Any predicate but a binding declaration's. */
type NonDeclaringCheck = FieldCheck & {
    readonly fieldKind?: Exclude<
        TaggedFieldCheck["fieldKind"],
        "bindingDeclaration"
    >;
};
/** The predicate a schema row must use for field `P` (issue #4451). A field
 *  named like a binding declaration (`BindingFieldName`, the one naming rule
 *  in `bindingFields.ts`) must be checked by a {@link BindingDeclarationCheck}
 *  — so an untagged one, or one tagged without its family, is a `check:ts`
 *  error — and no other field may be. A field that admits every `EffectValue`
 *  must be an {@link AmountCheck}. */
type CheckFor<U, P> = P extends BindingFieldName
    ? BindingDeclarationCheck
    : EffectValue extends NonNullable<OpFieldType<U, P>>
      ? AmountCheck
      : NonDeclaringCheck;

type OpVariant<K extends EffectOp["op"]> = Extract<EffectOp, { op: K }>;
type KeysOfAnyVariant<U> = U extends unknown ? keyof U : never;
type OptionalKeysOf<T> = {
    [P in keyof T]-?: object extends Pick<T, P> ? P : never;
}[keyof T];
type OptionalInAnyVariant<U> = U extends unknown ? OptionalKeysOf<U> : never;
type RequiredOpFields<U> = Exclude<keyof U, OptionalInAnyVariant<U> | "op">;
type OptionalOpFields<U> = Exclude<
    KeysOfAnyVariant<U>,
    RequiredOpFields<U> | "op"
>;
type FieldChecks<U, K extends PropertyKey> = { [P in K]: CheckFor<U, P> };
type TypedOpSchema<U> = Omit<OpSchema, "required" | "optional"> & {
    required: FieldChecks<U, RequiredOpFields<U>>;
} & ([OptionalOpFields<U>] extends [never]
        ? { optional?: never }
        : { optional: FieldChecks<U, OptionalOpFields<U>> });
type OpSchemaTable = {
    [K in EffectOp["op"]]: TypedOpSchema<OpVariant<K>>;
};

/** CR 107.1 — amounts/counts written as literals are positive integers. */
function isPositiveInt(value: unknown): boolean {
    return typeof value === "number" && Number.isInteger(value) && value > 0;
}

/** A `dealDamageToEach` controller scope (CR 109.5): the resolving
 *  controller's or their opponent's recipients. */
function isEachDamagePlayerRef(value: unknown): boolean {
    return value === "controller" || value === "opponent";
}

/** A `dealDamageToEach` `creatures` half: an optional controller scope and an
 *  optional battlefield-reading card filter (the same fence a `forEach`
 *  permanents selector draws — the matcher is `toPermanentFilter`, so a
 *  hidden-zone-only field would silently match everything). */
function isEachDamageCreatures(value: unknown): boolean {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    const half = value as Record<string, unknown>;
    const allowed = new Set(["controller", "filter"]);
    if (!Object.keys(half).every((k) => allowed.has(k))) return false;
    if ("controller" in half && !isEachDamagePlayerRef(half.controller)) {
        return false;
    }
    // The primitive forces Creature over any `type` the filter carries, so a
    // card-type restriction would validate and then widen to every creature
    // (fail-open); it is spelled `any: [{ type }]` instead.
    if (
        typeof half.filter === "object" &&
        half.filter !== null &&
        "type" in half.filter
    ) {
        return false;
    }
    return (
        !("filter" in half) ||
        isCardFilter(half.filter, {
            allowHasAbility: true,
            allowLiveState: true,
            allowControlledSinceTurnStart: true,
            rejectHiddenZoneFields: true,
        })
    );
}

/** A `dealDamageToEach` `players` half: both players or one scoped side. */
function isEachDamagePlayers(value: unknown): boolean {
    return value === "each" || isEachDamagePlayerRef(value);
}

/** A `dealDamageDividedAsChosen` Op's `total` (CR 601.2d / 120.4): the exact
 *  `TargetRequirement.divideAsChosen.total` vocabulary — a positive-int literal,
 *  the announced {X} (`"X"`, Fire Covenant), or X+1 (`"X+1"`, Meteor Shower). */
function isDivideTotal(value: unknown): boolean {
    return isPositiveInt(value) || value === "X" || value === "X+1";
}

/** A `dealDamageDividedAsChosen` total: the divide vocabulary above, or a
 *  text-defined quantity (`TargetCountQuantity` — a `count` or `kickerCount`
 *  value) read at announcement (CR 601.2d). */
function isDamageDivideTotal(value: unknown): boolean {
    return (
        isDivideTotal(value) || isCountValue(value) || isKickerCountValue(value)
    );
}

/** A base P/T value for the `animate` Op (issue #1317) — unlike CR 107.1's
 *  positive-int-literal rule for `EffectValue` AMOUNTS, a creature's base
 *  power/toughness is a plain characteristic and 0 is legal (Earthbend N's
 *  "becomes a 0/0 creature"). Still a non-negative integer — no card in scope
 *  animates to a negative base P/T. */
function isNonNegativeInt(value: unknown): boolean {
    return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

/** A `choice` Op's `count` (issue #677): a plain positive-int literal (an
 *  EXACT pick count) or a `{ min, max }` range (an OPTIONAL pick count — "you
 *  may search…", "up to two…"). `min` is a non-negative int, `max` a
 *  positive int, `min <= max` — mirrors `PendingChoice.count`'s existing
 *  fixed-N / range union (`getPendingChoiceMin` / `getPendingChoiceMax`).
 *  Issue #5559 — or any non-literal `EffectValue`, a COMPUTED exact count
 *  (Balance's "the rest" above the fewest any player controls). A range's
 *  `max` may be computed the same way, with `min: 0`. */
function isChoiceCount(value: unknown): boolean {
    if (isPositiveInt(value)) return true;
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    if (!("min" in value) && !("max" in value)) return isEffectValue(value);
    const keys = Object.keys(value);
    if (keys.length !== 2 || !keys.includes("min") || !keys.includes("max")) {
        return false;
    }
    const { min, max } = value as { min: unknown; max: unknown };
    // A COMPUTED ceiling (CR 701.23h — "up to one basic land card per
    // creature of theirs exiled this way") has no static size to order `min`
    // against, so it pairs with `min: 0` only: "up to N" is the one printed
    // shape, and the interpreter raises nothing when it resolves to 0.
    if (typeof max === "object" && max !== null) {
        return min === 0 && isEffectValue(max);
    }
    return (
        typeof min === "number" &&
        Number.isInteger(min) &&
        min >= 0 &&
        typeof max === "number" &&
        Number.isInteger(max) &&
        max > 0 &&
        min <= max
    );
}

/** `{ target: n }` — an announced-target slot index (CR 601.2c order). */
function isTargetRef(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    if (keys.length !== 1 || keys[0] !== "target") return false;
    const n = (value as { target: unknown }).target;
    return typeof n === "number" && Number.isInteger(n) && n >= 0;
}

/** A LIST-valued capture source (ADR 0049, issue #866): exactly
 *  `{ select: { set: "combatPartners", of: { target: n } } }` (`of` an
 *  announced target slot) or `{ select: { set: "bound", ref: "$x" } }` (issue
 *  #3812 — freeze an earlier picks/list binding; its family is checked by
 *  `checkCaptureSource`). Restricted to the capture-source position, so the
 *  shape is frozen here rather than in `isForEachSelector`. */
function isListCaptureSource(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    if (keys.length !== 1 || keys[0] !== "select") return false;
    const select = (value as { select: unknown }).select;
    if (typeof select !== "object" || select === null) return false;
    const s = select as Record<string, unknown>;
    if (Object.keys(s).length !== 2) return false;
    if (s.set === "bound") return isBindingName(s.ref);
    return s.set === "combatPartners" && isTargetRef(s.of);
}

/** A `bind` name (ADR 0045) — a `$`-prefixed identifier. Property-path
 *  validity of the refs that read it is checked in the ordered ref pass.
 *
 *  A RESERVED target-slot name (`$target0`, issue #2065) is rejected: the
 *  interpreter resolves those from the announced `targets` array and never
 *  consults the binding store, so a bind under that name would be written and
 *  then silently ignored by every reader — a shadowing bug with no symptom.
 *  Rejecting it statically is the fail-closed half of reserving the name. */
function isBindingName(value: unknown): boolean {
    return (
        typeof value === "string" &&
        /^\$[A-Za-z][A-Za-z0-9]*$/.test(value) &&
        !isReservedTargetBinding(value)
    );
}

/** A binding-declaration field's predicate (issue #4451): the name's SHAPE is
 *  `isBindingName`'s; the family the declared name joins is the caller's, and
 *  is required — see {@link BindingDeclarationCheck}. */
function bindingDeclaration(
    binding: BindingKind,
    scopedTo?: string
): BindingDeclarationCheck {
    const check = (value: unknown) => isBindingName(value);
    return Object.assign(
        check,
        scopedTo === undefined
            ? { fieldKind: "bindingDeclaration" as const, binding }
            : { fieldKind: "bindingDeclaration" as const, binding, scopedTo }
    );
}

/** `{ ref: "$target<N>.name" }` — SHAPE only (issue #2065). The reserved
 *  announced-target ref, the one property-path ref legal in a `name` filter
 *  position. `$target<N>` with any OTHER property, and a bare `$target<N>`,
 *  both fail here (see `parseTargetNameRef`). */
function isTargetNameRef(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    return (
        keys.length === 1 &&
        keys[0] === "ref" &&
        typeof (value as { ref: unknown }).ref === "string" &&
        parseTargetNameRef((value as { ref: string }).ref) !== null
    );
}

/** `{ ref: "$binding.name" }` — SHAPE only (issue #2711). The CR 608.2h
 *  last-known name of an object SNAPSHOT binding, the second property-path ref
 *  a `name` filter position accepts alongside the reserved `$target<N>.name`.
 *  Whether the binding exists and names a SNAPSHOT is decided by the ordered
 *  ref pass. */
function isSnapshotNameRef(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    return (
        keys.length === 1 &&
        keys[0] === "ref" &&
        typeof (value as { ref: unknown }).ref === "string" &&
        parseSnapshotNameRef((value as { ref: string }).ref) !== null
    );
}

/** `{ ref: "$binding.property" }` or the BARE `{ ref: "$binding" }` — SHAPE
 *  only (a single `ref` key holding a `$binding[.property]` string). Whether
 *  the binding exists, which FAMILY it belongs to, and whether the property is
 *  legal are all decided by the ordered ref pass (`checkRefUses`).
 *
 *  The bare form is the NUMERIC binding read (CR 107.1b / 107.3f, issue #1701):
 *  `count: { ref: "$paid" }` reads the amount a numeric nomination
 *  paid. Admitting it here is a shape widening only — `checkRefUse`'s bare
 *  numeric branch still rejects a bare ref naming any other family, so a
 *  `{ ref: "$snapshot" }` in a numeric position is refused exactly as it was
 *  before (as a malformed ref then, as a family mismatch now, with a message
 *  that says which). */
function isRefValue(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    return (
        keys.length === 1 &&
        keys[0] === "ref" &&
        typeof (value as { ref: unknown }).ref === "string" &&
        /^\$[A-Za-z][A-Za-z0-9]*(\.[A-Za-z]+)?$/.test(
            (value as { ref: string }).ref
        )
    );
}

/** CR 105.2 / 608.2h (issue #3806) — `EffectCardFilter.color`'s dynamic shape,
 *  `{ sacrificed: { read: "colors" } }`. Shape-only: there is no binding to
 *  resolve and no `plus`, so an extra key is a typo, never a widening. */
function isSacrificedColorsRef(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    if (keys.length !== 1 || keys[0] !== "sacrificed") return false;
    const inner = (value as { sacrificed: unknown }).sacrificed;
    if (typeof inner !== "object" || inner === null) return false;
    const innerKeys = Object.keys(inner);
    return (
        innerKeys.length === 1 &&
        innerKeys[0] === "read" &&
        (inner as { read: unknown }).read === "colors"
    );
}

/** CR 602.2b / 105.2 (issue #5410) — `EffectCardFilter.color`'s second dynamic
 *  shape, `{ manaSpent: { read: "colors" } }`: the colours of the mana noted on
 *  this activation's payment. Shape-only, like {@link isSacrificedColorsRef}. */
function isManaSpentColorsRef(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    if (keys.length !== 1 || keys[0] !== "manaSpent") return false;
    const inner = (value as { manaSpent: unknown }).manaSpent;
    if (typeof inner !== "object" || inner === null) return false;
    const innerKeys = Object.keys(inner);
    return (
        innerKeys.length === 1 &&
        innerKeys[0] === "read" &&
        (inner as { read: unknown }).read === "colors"
    );
}

/** A value or a non-empty array of values, each satisfying `check` — the
 *  shared OR-within-a-field shape `EffectCardFilter.type` / `.subtype` /
 *  `.color` use (issue #677, mirrors `PermanentFilter`'s own array fields). */
function isValueOrArray(
    value: unknown,
    check: (v: unknown) => boolean
): boolean {
    if (Array.isArray(value)) return value.length > 0 && value.every(check);
    return check(value);
}

/** `{ type?, excludeType?, subtype?, supertype?, color?, excludeColor?,
 *  manaValueAtMost?, isToken?, enteredThisTurn?, name? }` — the minimal card filter for a
 *  `count` set or a `choice` Op's
 *  zone-restricted candidates. `type`/`excludeType`/`subtype`/
 *  `color`/`excludeColor` accept a single value OR a non-empty array (OR
 *  within the field — a fetchland's "a Forest or Island card"). `excludeType`
 *  is the negative of `type` — Thoughtseize's "nonland card",
 *  Duress's "noncreature, nonland card". `supertype` is the "search for a
 *  BASIC land card" restriction (CR 205.4a) and its value must be a real
 *  printed supertype (reuses `TOKEN_SUPERTYPES`). `color` reuses
 *  `TOKEN_COLORS`; `excludeColor` is its negative — Krovikan
 *  Sorcerer's "a NONBLACK card". `manaValueAtMost` is a mana-value ceiling: a
 *  non-negative integer literal (Spellseeker's "mana value 2 or less") OR the
 *  dynamic chosen-cost `{ X: true }` (Green Sun's Zenith's "mana
 *  value X or less", resolved via `ctx.getX()` at resolution — the same shape
 *  every other `EffectXValue` site uses). */
function isCardFilter(
    value: unknown,
    opts?: {
        allowHasAbility?: boolean;
        allowLiveState?: boolean;
        allowControlledSinceTurnStart?: boolean;
        allowExcludeSource?: boolean;
        rejectHiddenZoneFields?: boolean;
    }
): boolean {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    const allowHasAbility = opts?.allowHasAbility ?? false;
    const allowLiveState = opts?.allowLiveState ?? false;
    const allowControlledSinceTurnStart =
        opts?.allowControlledSinceTurnStart ?? false;
    const allowExcludeSource = opts?.allowExcludeSource ?? false;
    // issue #1898 finding 3 — `manaCostEquals` is honest ONLY on a hidden-zone
    // card shape (`matchesCardFilter`'s `card.cost`, read from the registry by
    // `getHandCards`/`getLibraryCards`/`getGraveyardCards`/`getExileCards`).
    // `toPermanentFilter` (`gre/effects/interpreter.ts`) does NOT map this
    // field onto `PermanentFilter` — so a battlefield-guaranteed selector
    // (`choice`/`count`/`forEach`/`divideIntoPiles` with `zone:
    // "battlefield"`, or `objectMatchesFilter`'s live-permanent read) would
    // validate cleanly and then silently match EVERY permanent at runtime
    // (fail OPEN), inverted from `hasAbility`/`isAttacking`'s opt-IN gate:
    // this field opt-OUTs at exactly those same battlefield-guaranteed sites.
    const rejectHiddenZoneFields = opts?.rejectHiddenZoneFields ?? false;
    const entries = Object.entries(value);
    // CR 205.3m (issue #6618) — `sharesCreatureTypeWith` and a `subtype` in the
    // same clause are an AND of two subtype sets, which `PermanentFilter`'s
    // single subtype slot cannot express: refused rather than half-honoured.
    if ("sharesCreatureTypeWith" in value && "subtype" in value) return false;
    return entries.every(([k, v]) => {
        if (
            k === "type" ||
            k === "excludeType" ||
            k === "excludeSubtype" ||
            k === "castFaceType"
        ) {
            return isValueOrArray(
                v,
                (m) => typeof m === "string" && m.length > 0
            );
        }
        // CR 205.3 (issue #3721) — `subtype` additionally accepts a bare
        // `{ ref: "$binding" }` naming a `chooseCreatureType` Op's chosen-type
        // binding (Tsabo's Decree). Shape only here, exactly as `name`'s own
        // ref form is: the binding's EXISTENCE and FAMILY are checked by the
        // ordered ref pass, which is the only pass that can see the Ops before
        // this one.
        if (k === "subtype") {
            if (isBareRef(v) || isSourceChosenSubtypeRef(v)) return true;
            return isValueOrArray(
                v,
                (m) => typeof m === "string" && m.length > 0
            );
        }
        // CR 205.3m (issue #6618) — "shares a creature type with <object>".
        // Shape only: the ordered ref pass checks the binding / `$event` family.
        if (k === "sharesCreatureTypeWith") {
            return isObjectSelector(v);
        }
        if (k === "supertype") {
            return typeof v === "string" && TOKEN_SUPERTYPES.has(v);
        }
        if (k === "excludeSupertype") {
            // issue #999 — negative of `supertype` ("nonbasic land"), a real
            // printed supertype or non-empty array of them.
            return isValueOrArray(
                v,
                (m) => typeof m === "string" && TOKEN_SUPERTYPES.has(m)
            );
        }
        if (k === "color") {
            // CR 105.2 / 608.2h (issue #3806) — the DYNAMIC shape beside the
            // literal one: `{ sacrificed: { read: "colors" } }`, the colours
            // of the permanent sacrificed to pay this spell's additional cost
            // (Mind Extraction). Exactly those two keys and exactly that
            // `read` literal — "colors" is DISJOINT from the numeric
            // `EffectSacrificedValue` reads ("manaValue"/"power"/"toughness"),
            // so neither spelling validates in the other's position and
            // `resolveValue`'s `sacrificed` branch can never be handed a
            // colour read.
            if (isSacrificedColorsRef(v)) return true;
            // issue #5410 — the mana-spent colours (Protective Sphere).
            if (isManaSpentColorsRef(v)) return true;
            return isValueOrArray(
                v,
                (m) => typeof m === "string" && TOKEN_COLORS.has(m)
            );
        }
        // issue #1287 — negative of `color` (Krovikan Sorcerer's "a NONBLACK
        // card"), same shape as `excludeType`/`excludeSupertype`.
        if (k === "excludeColor") {
            return isValueOrArray(
                v,
                (m) => typeof m === "string" && TOKEN_COLORS.has(m)
            );
        }
        // CR 105.2b (issue #3837) — "multicolored" as a colour COUNT bound.
        // A positive integer literal only: zero is no constraint at all (every
        // object has at least zero colours) and would read as an author
        // mistake rather than a selector, and there is no dynamic form because
        // no printed line scales the bound. Bounded ABOVE by five, unlike
        // `powerAtLeast`: CR 105.2 gives an object at most the five colors, so
        // a bound of six is unsatisfiable and would validate, then silently
        // match nothing.
        if (k === "colorCountAtLeast") {
            return (
                typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 5
            );
        }
        if (k === "manaValueAtMost") {
            return (
                (typeof v === "number" && Number.isInteger(v) && v >= 0) ||
                isXValue(v) ||
                // CR 608.2h — "X is 2 plus the sacrificed creature's mana
                // value": the cost-sacrifice snapshot, read at resolution.
                isSacrificedValue(v)
            );
        }
        // issue #1083 — exact mana-value match, `manaValueAtMost`'s sibling.
        if (k === "manaValueEquals") {
            return (
                (typeof v === "number" && Number.isInteger(v) && v >= 0) ||
                isXValue(v) ||
                // CR 122.1 (issue #10505) — "equal to the number of <kind>
                // counters on this artifact".
                isCountersValue(v) ||
                // CR 608.2h — "equal to 1 plus the sacrificed creature's mana
                // value": the cost-sacrifice snapshot, read at resolution.
                isSacrificedValue(v) ||
                // CR 107.1c — "equal to that number": a numeric binding (a
                // `chooseNumber` bind); its family is the ref pass's check.
                isRefValue(v)
            );
        }
        // issue #1881 (ADR 0078 decision 8) — exact structural MANA-COST
        // match (CR 202), distinct from `manaValueEquals` above. A single
        // `ManaCost` value or a non-empty array of them (OR, mirroring
        // `type`/`subtype`/`color`'s own array semantics). Honest on a
        // hidden-zone card shape (`matchesCardFilter` fails CLOSED for a card
        // shape with no `cost` slot) but NOT on a live battlefield permanent
        // (`toPermanentFilter` has no mapping for it, issue #1898 finding 3)
        // — `rejectHiddenZoneFields` opts a battlefield-guaranteed site OUT,
        // the inverse of `hasAbility`/`isAttacking`'s opt-IN gate above.
        if (k === "manaCostEquals") {
            if (rejectHiddenZoneFields) return false;
            return isValueOrArray(v, isManaCostFilterValue);
        }
        // CR 702.34a — "with flashback", a hidden-zone quality read off the
        // card's flashback cost. Gated exactly like `manaCostEquals`:
        // `toPermanentFilter` has no mapping for it, so a battlefield site
        // would match every permanent (fail OPEN). Only `true` is a form.
        if (k === "hasFlashback") {
            if (rejectHiddenZoneFields) return false;
            return v === true;
        }
        if (k === "isToken") {
            return typeof v === "boolean";
        }
        // CR 400.7 (issue #1458) — "entered the battlefield this turn", read
        // off the `enteredOnTurn` entry stamp the engine writes on every
        // battlefield entry (`markEnteredThisTurn`). Shape mirrors `isToken`
        // exactly: a plain boolean.
        if (k === "enteredThisTurn") {
            return typeof v === "boolean";
        }
        // A FIXED literal name, or a bare `{ ref: "$binding" }`
        // naming a `nameCard` Op's chosen-name binding (Desperate Research's
        // "put all of them with THAT name into your hand"). The ref's
        // binding existence / family is checked by the ordered ref pass, not
        // here (shape-only, mirrors every other field in this function).
        // OR the reserved `{ ref: "$target<N>.name" }`, the
        // announced target's own live name (Winnow). Shape-only here too: it
        // is the ONLY property-path ref a `name` position accepts, and the
        // ordered ref pass re-checks that (a `$target0.power` in this position
        // is a static error, not a runtime `undefined`).
        // OR a `{ ref: "$binding.name" }` snapshot property path:
        // the CR 608.2h last-known name of an object an earlier Op bound
        // (Haunting Echoes' graveyard-set `forEach` member). Shape-only here
        // too; the ordered ref pass enforces the SNAPSHOT family, so a picks
        // binding written as `$picked.name` is a static error rather than a
        // runtime `undefined`.
        if (k === "name") {
            return (
                (typeof v === "string" && v.length > 0) ||
                isBareRef(v) ||
                isTargetNameRef(v) ||
                isSnapshotNameRef(v)
            );
        }
        // CR 122.6 (issue #1156) — "with a <type> counter on it". `type` is a
        // non-empty counter type string; optional `min` is a positive integer
        // (default 1 when omitted).
        if (k === "hasCounter") {
            // `toPermanentFilter` has no mapping for it (`PermanentFilter`
            // carries no counters slot): a battlefield site would match every
            // permanent, so it is hidden-zone-only like `manaCostEquals`.
            if (rejectHiddenZoneFields) return false;
            if (typeof v !== "object" || v === null || Array.isArray(v)) {
                return false;
            }
            const hc = v as Record<string, unknown>;
            const validType = typeof hc.type === "string" && hc.type.length > 0;
            const validMin =
                hc.min === undefined ||
                (typeof hc.min === "number" &&
                    Number.isInteger(hc.min) &&
                    hc.min >= 1);
            const knownKeys = Object.keys(hc).every(
                (key) => key === "type" || key === "min"
            );
            return validType && validMin && knownKeys;
        }
        // issue #897 — the OR-ACROSS-fields disjunctive clause list. A
        // non-empty array of full `EffectCardFilter` clauses, each itself
        // validated by this same function (an AND-of-fields shape, may
        // itself carry `any` — recursion is harmless, unused by any shipped
        // card, but not worth forbidding for a "generalize, don't add" shape).
        if (k === "any") {
            return (
                Array.isArray(v) &&
                v.length > 0 &&
                v.every((clause) =>
                    isCardFilter(clause, {
                        allowHasAbility,
                        allowLiveState,
                        allowControlledSinceTurnStart,
                        allowExcludeSource,
                        rejectHiddenZoneFields,
                    })
                )
            );
        }
        // CR 702 (issue #1097) — "with <keyword>" (Canopy Surge's "each
        // creature with flying"). A non-empty keyword string, shape mirrors
        // `name`'s literal-string branch. MEANINGFUL ONLY on a live
        // battlefield permanent read (`toPermanentFilter` → `requireAbility`,
        // `matchesPermanentFilter`) — a hidden-zone/snapshot card shape
        // (`matchesCardFilter`, hand/library/graveyard/exile cards, or a CR
        // 608.2h characteristics snapshot) carries no ability data at all, so
        // silently accepting the field there would fail OPEN: it would
        // validate but match every card at runtime (the #897 failure class
        // this repo already caught once). `allowHasAbility` is threaded in
        // ONLY from the battlefield-guaranteed selector sites
        // (`objectMatchesFilter`, a `forEach`/pile `{ set: "permanents",
        // zone: "battlefield" }` selector, and a `count`/`choice` site whose
        // sibling `zone` is confirmed `"battlefield"`) — every other site
        // rejects it as a static authoring error instead of a silent runtime
        // wrong answer.
        if (k === "hasAbility" || k === "excludeAbility") {
            if (!allowHasAbility) return false;
            return typeof v === "string" && v.length > 0;
        }
        // CR 508.1 (issue #1097 — Tangle's "each attacking creature").
        // Same battlefield-only honesty rule as `hasAbility` right above: a
        // hidden-zone/snapshot card shape carries no combat role at all, so
        // `allowLiveState` is threaded in ONLY from the same
        // battlefield-guaranteed selector sites `hasAbility` already uses.
        if (k === "isAttacking") {
            if (!allowLiveState) return false;
            return typeof v === "boolean";
        }
        // CR 110.5 / 701.26a (issue #3244 — Myr Battlesphere's "untapped Myr
        // you control"). The tapped STATUS is live battlefield state exactly
        // like `isAttacking`, so it rides the SAME `allowLiveState` gate: a
        // hidden-zone/snapshot card has no status, and `matchesCardFilter`
        // would silently ignore the field (fail OPEN).
        if (k === "tapped") {
            if (!allowLiveState) return false;
            return typeof v === "boolean";
        }
        // CR 702.171b — "Only permanents can be or become saddled": the
        // designation is battlefield state, on the SAME `allowLiveState` gate.
        if (k === "saddled") {
            if (!allowLiveState) return false;
            return typeof v === "boolean";
        }
        // CR 702.185a — "was cast for its warp cost": the marker lives on the
        // permanent the spell became, on the SAME gate.
        if (k === "warped") {
            if (!allowLiveState) return false;
            return typeof v === "boolean";
        }
        // CR 613.4 (issue #9480) — "a creature with power N or greater":
        // EFFECTIVE power is live battlefield state (layer 7), absent from a
        // hidden-zone/snapshot card, so it rides the SAME `allowLiveState`
        // gate. A positive integer literal: zero would admit every creature.
        if (k === "powerAtLeast") {
            if (!allowLiveState) return false;
            return typeof v === "number" && Number.isInteger(v) && v >= 1;
        }
        // CR 208.1 — "with power N or less": a hidden-zone card reports its
        // power, so the ceiling is not live state and rides no gate. Zero is a
        // real bound ("power 0 or less").
        if (k === "powerAtMost") {
            return typeof v === "number" && Number.isInteger(v) && v >= 0;
        }
        // CR 208.1 — "with toughness N or less", the same reading.
        if (k === "toughnessAtMost") {
            return typeof v === "number" && Number.isInteger(v) && v >= 0;
        }
        // "…that they controlled since the beginning of the turn" (Keldon
        // Twilight, PLS). Same battlefield-only honesty rule as
        // `hasAbility`/`isAttacking` above: a card in a hidden zone has no
        // controller at all (CR 108.4), so accepting the field there would
        // validate and then match every card at runtime.
        if (k === "controlledSinceTurnStart") {
            if (!allowControlledSinceTurnStart) return false;
            return typeof v === "boolean";
        }
        // Reflexive self-exclude (issue #2373, Gut, True Soul Zealot —
        // "sacrifice ANOTHER creature or an artifact"). Same battlefield-only
        // honesty rule as `hasAbility`/`isAttacking`/`controlledSinceTurnStart`
        // above: a hidden-zone card has no source-identity to compare against.
        if (k === "excludeSource") {
            if (!allowExcludeSource) return false;
            return typeof v === "boolean";
        }
        return false;
    });
}

/** Whether an `EffectCardFilter` uses `hasAbility`, directly or nested inside
 *  an `any` clause (issue #1097) — used by the `choice` Op's cross-field
 *  `check` to reject it outside `zone: "battlefield"` (the field-level
 *  `isCardFilter` call there is deliberately permissive since it can't see
 *  the sibling `zone` field; this is the zone-aware second pass). */
function filterUsesHasAbility(value: unknown): boolean {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    const f = value as Record<string, unknown>;
    if (
        (typeof f.hasAbility === "string" && f.hasAbility.length > 0) ||
        (typeof f.excludeAbility === "string" && f.excludeAbility.length > 0)
    ) {
        return true;
    }
    return (
        Array.isArray(f.any) &&
        f.any.some((clause) => filterUsesHasAbility(clause))
    );
}

/** Whether `value` is the reserved resolving-source selector `{ ref: "$source" }`. */
function isSourceRef(value: unknown): boolean {
    return (
        typeof value === "object" &&
        value !== null &&
        (value as { ref?: unknown }).ref === "$source"
    );
}

/** Whether an `EffectCardFilter` uses LIVE battlefield state — `isAttacking`
 *  (issue #1097), `tapped` (issue #3244), `saddled` or `powerAtLeast` (issue
 *  #9480) — directly or nested inside an
 *  `any` clause: the sibling of `filterUsesHasAbility` right above, same
 *  rationale and same single call site (the `choice` Op's cross-field
 *  `check`). */
function filterUsesLiveState(value: unknown): boolean {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    const f = value as Record<string, unknown>;
    if (
        typeof f.isAttacking === "boolean" ||
        typeof f.tapped === "boolean" ||
        // CR 702.171b — only permanents can be saddled.
        typeof f.saddled === "boolean" ||
        // CR 702.185a — the warp marker sits on a permanent.
        typeof f.warped === "boolean" ||
        // CR 613.4 (issue #9480) — effective power is battlefield state.
        typeof f.powerAtLeast === "number"
    ) {
        return true;
    }
    return (
        Array.isArray(f.any) &&
        f.any.some((clause) => filterUsesLiveState(clause))
    );
}

/** Whether an `EffectCardFilter` uses `controlledSinceTurnStart`, directly or
 *  nested inside an `any` clause — the third sibling of
 *  `filterUsesHasAbility`/`filterUsesLiveState`, same rationale (a card in a
 *  hidden zone has no controller at all, CR 108.4) and same single call site
 *  (the `choice` Op's cross-field `check`). */
function filterUsesControlledSinceTurnStart(value: unknown): boolean {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    const f = value as Record<string, unknown>;
    if (typeof f.controlledSinceTurnStart === "boolean") {
        return true;
    }
    return (
        Array.isArray(f.any) &&
        f.any.some((clause) => filterUsesControlledSinceTurnStart(clause))
    );
}

/** Whether an `EffectCardFilter` uses `excludeSource`, directly or nested
 *  inside an `any` clause (issue #2373) — the fourth sibling of
 *  `filterUsesHasAbility`/`filterUsesLiveState`/
 *  `filterUsesControlledSinceTurnStart`, same rationale (a hidden-zone card
 *  has no source-identity to compare against) and same single call site (the
 *  `choice` Op's cross-field `check`). */
function filterUsesExcludeSource(value: unknown): boolean {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    const f = value as Record<string, unknown>;
    if (typeof f.excludeSource === "boolean") {
        return true;
    }
    return (
        Array.isArray(f.any) &&
        f.any.some((clause) => filterUsesExcludeSource(clause))
    );
}

/** Whether an `EffectCardFilter` uses `manaCostEquals`, directly or nested
 *  inside an `any` clause (issue #1898 finding 3) — the INVERTED sibling of
 *  `filterUsesHasAbility`/`filterUsesLiveState`: those two gate a field IN
 *  for `zone: "battlefield"`, this one gates `manaCostEquals` OUT there,
 *  because `toPermanentFilter` has no mapping for it (would fail OPEN,
 *  matching every permanent) — the `choice` Op's cross-field `check` is the
 *  one call site (`filter`'s field-level validation can't see the sibling
 *  `zone` value the field-level `isCardFilter` call there is field-level
 *  permissive for the very same reason `hasAbility`/`isAttacking` are). */
function filterUsesManaCostEquals(value: unknown): boolean {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    const f = value as Record<string, unknown>;
    if (
        f.manaCostEquals !== undefined ||
        f.hasFlashback !== undefined ||
        f.hasCounter !== undefined ||
        f.castFaceType !== undefined
    ) {
        return true;
    }
    return (
        Array.isArray(f.any) &&
        f.any.some((clause) => filterUsesManaCostEquals(clause))
    );
}

/** Valid `EffectTokenSpec.types` members (CR 300.1). Mirrors the `CardType`
 *  union; a token type outside this set is rejected. */
const TOKEN_CARD_TYPES = new Set([
    "Creature",
    "Planeswalker",
    "Instant",
    "Sorcery",
    "Artifact",
    "Enchantment",
    "Land",
    "Battle",
    "Kindred",
]);

/** A non-empty list of card types — `castDuringResolution.spellTypes` and its
 *  rider scope (CR 709.3a / 712.8c / 716.3a). */
function isCardTypeList(value: unknown): boolean {
    return isNonEmptyStringArray(value, TOKEN_CARD_TYPES);
}

/** Valid `EffectTokenSpec.supertypes` members (CR 205.4). */
const TOKEN_SUPERTYPES = new Set([
    "Basic",
    "Legendary",
    "Ongoing",
    "Snow",
    "World",
]);

/** Valid `EffectTokenSpec.colors` members (CR 105.1, the five colors + C). */
const TOKEN_COLORS = new Set(["W", "U", "B", "R", "G", "C"]);

/** Valid colours in a source-scoped `preventDamage` shield's `match.colors`
 *  (issue #1955) — WUBRG only (CR 105.1). */
const SHIELD_MATCH_COLORS = new Set(["W", "U", "B", "R", "G"]);

/** Valid `{ devotion: { color } }` colours (CR 700.5, issue #2070) — WUBRG
 *  only, mirroring `SHIELD_MATCH_COLORS`: devotion is a per-CR-105.1a-colour
 *  count and colourless is not one. */
const DEVOTION_COLORS = new Set(["W", "U", "B", "R", "G"]);

/** Valid `grantGraveyardPlay.actions` members (issue #1149, ADR 0093) — which
 *  actions a graveyard play permission grant licenses. */
const GRAVEYARD_PLAY_ACTIONS = new Set(["play-land", "cast"]);

/** The word families a text change replaces (CR 612.2, `TextChange.kind`). */
const TEXT_CHANGE_KINDS = new Set<string>(["color-word", "land-type"]);

function isStringArray(value: unknown, allowed?: Set<string>): boolean {
    return (
        Array.isArray(value) &&
        value.every(
            (v) =>
                typeof v === "string" &&
                v.length > 0 &&
                (allowed === undefined || allowed.has(v))
        )
    );
}

/** `isStringArray` that additionally REJECTS the empty array. For a field
 *  whose empty form is not a legal value rather than a meaningful one — a card
 *  TYPE line (CR 205.1: every object has at least one card type, so
 *  `setCardTypes` with `types: []` is malformed), as opposed to `setColor`'s
 *  `colors: []`, which is the perfectly legal "becomes colorless". */
function isNonEmptyStringArray(value: unknown, allowed?: Set<string>): boolean {
    return (
        Array.isArray(value) &&
        value.length > 0 &&
        isStringArray(value, allowed)
    );
}

/** The JSON-pure token spec of a `createToken` Op (issue #847, `EffectTokenSpec`).
 *  Every printed characteristic a token enters with, all plain data — name +
 *  a non-empty types array are required; subtypes / supertypes / P/T / colors /
 *  keyword static abilities / token art are optional. `staticEffects` is
 *  deliberately NOT accepted (its predicates carry closures — a token needing
 *  continuous static effects stays a `resolve()` card). Unknown keys are
 *  rejected: the grammar is frozen (ADR 0045). */
/** A token-scoped activated ability's JSON-pure `cost` (issue #1191, extended
 *  #778): the legs a token can plausibly need — `tap` (a manland-style
 *  token), `mana` (a `ManaCost`), `sacrifice` (the Clue/Treasure shape,
 *  "Sacrifice THIS token"), and `discardFilter` (the Blood shape, "{1}, {T},
 *  Discard a card, Sacrifice this token: Draw a card." — the SAME player-choice
 *  discard cost `ActivatedAbility.cost.discardFilter` already carries for a
 *  printed card's ability, e.g. Survival of the Fittest #901; a token ability
 *  is structurally an `ActivatedAbility`, so no new shape is invented, just
 *  the allow-list widened). Any other `ActivatedAbility.cost` leg (life,
 *  loyalty, removeCounter, other discard variants, …) is out of scope for a
 *  token spec until a real card needs it — "generalize, don't add" (extend
 *  this set when that happens, don't invent a parallel shape). */
const TOKEN_ABILITY_COST_KEYS = new Set([
    "tap",
    "mana",
    "sacrifice",
    "discardFilter",
    // CR 606.2 (issue #7198) — a planeswalker token's loyalty ability: CR
    // 701.71a's Jace token ("[−1]: Surveil 1", "[−3]: Draw a card"). A signed
    // integer, the same `ActivatedAbility.cost.loyalty` a printed
    // planeswalker's ability carries; CR 606.3/606.6 are enforced by the one
    // authority, `gre/loyalty.ts`, for token and card alike.
    "loyalty",
]);
function isTokenAbilityCost(value: unknown): boolean {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    const c = value as Record<string, unknown>;
    if (!Object.keys(c).every((k) => TOKEN_ABILITY_COST_KEYS.has(k))) {
        return false;
    }
    if ("tap" in c && typeof c.tap !== "boolean") return false;
    if ("mana" in c && !isManaCost(c.mana)) return false;
    if ("sacrifice" in c && typeof c.sacrifice !== "boolean") return false;
    // CR 606.4 — the cost is the loyalty counters the loyalty symbol shows.
    // The only token printing one (CR 701.71a's Jace) shows the symbol alone,
    // so another leg beside it is rejected until a real token needs one.
    if ("loyalty" in c) {
        if (typeof c.loyalty !== "number" || !Number.isInteger(c.loyalty)) {
            return false;
        }
        if (Object.keys(c).length !== 1) return false;
    }
    if ("discardFilter" in c) {
        const df = c.discardFilter;
        if (typeof df !== "object" || df === null || Array.isArray(df)) {
            return false;
        }
        const d = df as Record<string, unknown>;
        if (!Object.keys(d).every((k) => k === "filter" || k === "count")) {
            return false;
        }
        if (!isCardFilter(d.filter)) return false;
        if (
            typeof d.count !== "number" ||
            !Number.isInteger(d.count) ||
            d.count < 1
        ) {
            return false;
        }
    }
    return true;
}

/** A token-scoped activated ability (issue #1191, `EffectTokenSpec.activatedAbilities`):
 *  a RESTRICTED, JSON-pure subset of `ActivatedAbility` — `id` / `cost`
 *  (tap/mana/sacrifice only) / `oracleText` / `useStack` / `effects` /
 *  `manaChoices` (issue #2423, widened from the original #1191 shape).
 *  `resolve` / `effect` / any other `ActivatedAbility` field is rejected:
 *  DSL-only, mirroring `EffectTokenSpec` itself omitting `staticEffects`
 *  because closures can't survive JSON (ADR 0046). The ability's `effects[]`
 *  SHAPE is checked here; its deep ref/purity validity is checked separately
 *  by `validateEffectOpList`'s nested-`createToken` pass, in the ability's OWN
 *  scope (fresh `$source`), not the outer script's.
 *
 *  `manaChoices` (issue #2423) — a runtime colour-choice mana ability
 *  ("{T}, Sacrifice this artifact: Add one mana of any color.", the Treasure
 *  shape) — is `ManaCost[]`, already JSON-pure at the CARD level
 *  (`ActivatedAbility.manaChoices`, `types.ts:1180`); only the DSL-authoring
 *  ALLOWLIST here rejected it. Each option is validated with the SAME
 *  `isManaCost` a mana-cost `EffectValue` uses, so a token's manaChoices list
 *  accepts exactly the pip shapes a card-level one does — PLUS two fail-
 *  closed checks `isManaCost` alone does not make: the list must be
 *  non-empty, and every option must carry at least one positive pip
 *  (`hasManaCostPip`). Both guard the exact "empty array/object is truthy"
 *  hazard `gre/rules.ts:1333` documents for `getManaTapOptionsDetailed` — an
 *  `[]` or `[{}]` manaChoices list would report the token AS HAVING a mana
 *  ability while yielding zero (or a mana-less) usable option, an unusable
 *  ability shipped silently (review finding, #2423). The engine's own
 *  mana-tap-choice machinery (`hasManaAbility`/`getActivatedManaAbility`,
 *  `gre/constants.ts`; the commit path in `game.ts`) reads `manaChoices` off
 *  whatever `ActivatedAbility` it finds on the permanent's `CardDefinition` —
 *  it never distinguishes a card-level ability from one `createTokenPermanents`
 *  registered from a `TokenSpec`/`EffectTokenSpec` (`gre/state.ts`) — so no
 *  engine change was needed once this allowlist accepts the field; see
 *  `tokenManaChoicesTapUntap.test.ts` for the round-trip proof through the
 *  real tap-for-mana commit path. */
/** Every `ManaRestriction` literal — a `Record` so a new member reds `tsc` here
 *  (issue #8176: a token's mana ability may carry one, e.g. Powerstone). */
const MANA_RESTRICTIONS: Record<ManaRestriction, true> = {
    "creature-spell": true,
    "artifact-spell": true,
    "cumulative-upkeep": true,
    "artifact-ability": true,
    "legendary-spell": true,
    "not-nonartifact-spell": true,
    "colorless-eldrazi": true,
    "chosen-type-creature-spell": true,
    "instant-or-sorcery-spell": true,
    "creature-spell-mv4-or-x": true,
    "chosen-type-creature-spell-or-ability": true,
};

/** A token's own activated ability, in the restricted JSON-pure subset a token
 *  spec carries. The Oracle compiler asks the same question before emitting one
 *  (`oracle/lowerTokenAbilities.ts`). */
export function isTokenActivatedAbility(value: unknown): boolean {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    const a = value as Record<string, unknown>;
    const allowed = new Set([
        "id",
        "cost",
        "oracleText",
        "useStack",
        "effects",
        "manaChoices",
        "manaProduced",
        // CR 106.6 (issue #8176) — Powerstone's "This mana can't be spent to
        // cast a nonartifact spell": a plain string literal, survives the DB.
        "manaRestriction",
        // CR 111.10 / 601.2c / 602.3b (issue #2376) — the Map token's "{1},
        // {T}, Sacrifice this token: TARGET CREATURE YOU CONTROL explores.
        // ACTIVATE ONLY AS A SORCERY." Both fields are plain data (a
        // `TargetRequirement` literal, a boolean), so both survive the DB
        // round-trip; neither existed on this surface before because no shipped
        // token's own ability targeted or carried a timing restriction. Same
        // earn-it-card-by-card discipline as `TokenTriggeredEventKind`: this
        // allowlist grows only when a real token needs the field.
        "targetRequirement",
        "sorcerySpeedOnly",
    ]);
    if (!Object.keys(a).every((k) => allowed.has(k))) return false;
    if (typeof a.id !== "string" || a.id.length === 0) return false;
    if (!isTokenAbilityCost(a.cost)) return false;
    if (typeof a.oracleText !== "string" || a.oracleText.length === 0) {
        return false;
    }
    if (typeof a.useStack !== "boolean") return false;
    if ("effects" in a && !isOpList(a.effects)) return false;
    if (
        "manaChoices" in a &&
        !(
            Array.isArray(a.manaChoices) &&
            a.manaChoices.length > 0 &&
            a.manaChoices.every((m) => isManaCost(m) && hasManaCostPip(m))
        )
    ) {
        return false;
    }
    // CR 605.1a — the FIXED-output twin of `manaChoices` above. A token's
    // "Sacrifice this token: Add {C}." (Eldrazi Spawn) is a mana ability only
    // if it says so in a DESCRIPTOR: every mana authority — the tap-option
    // list, the client's tap affordance, the bot's mana census — recognises a
    // mana ability as `!useStack && (manaProduced | manaChoices |
    // manaColorSource | getManaChoices)` and never by reading an `effects`
    // body, which a fixed-output mana ability does not execute at all (the
    // mana is deposited structurally from this field). Rejecting the field
    // here forced token authors to ship the descriptor-less shape, which is
    // inert in the engine — the same defect Shelldock Isle shipped at the card
    // level. Validated with the SAME fail-closed pair as `manaChoices`: a real
    // `ManaCost` carrying at least one positive pip, so an empty `{}` cannot
    // report the token AS HAVING a mana ability while producing nothing.
    if (
        "manaProduced" in a &&
        !(isManaCost(a.manaProduced) && hasManaCostPip(a.manaProduced))
    ) {
        return false;
    }
    // CR 601.2c (issue #2376) — a token ability's own announced targets. Shape-
    // checked by the SAME `isInlineTargetRequirement` the `reflexiveTrigger` Op
    // uses; `tsc` enforces the field vocabulary against `TargetRequirement`
    // itself at authoring time, and this adds what tsc cannot — that the
    // requirement is pure JSON. Reusing that checker also inherits its
    // rejection of the CR 601.2c "up to X" object form (`count: {min, max:
    // "X"}`), which is the RIGHT default on this deliberately-restricted
    // surface even though the activated-ability announcement path could in
    // principle serve it: a token needing a variable target count is
    // stop-and-open-an-issue, not a shape to author blind.
    if (
        "targetRequirement" in a &&
        !isInlineTargetRequirement(a.targetRequirement)
    ) {
        return false;
    }
    // CR 602.3b via 307.5 (issue #2376) — "Activate only as a sorcery." A bare
    // boolean; `false` is rejected alongside a non-boolean because an explicit
    // `false` is the shape that reads as "I considered the restriction" while
    // encoding its absence — omit the field instead.
    if ("sorcerySpeedOnly" in a && a.sorcerySpeedOnly !== true) return false;
    if (
        "manaRestriction" in a &&
        !(
            typeof a.manaRestriction === "string" &&
            Object.prototype.hasOwnProperty.call(
                MANA_RESTRICTIONS,
                a.manaRestriction
            )
        )
    ) {
        return false;
    }
    return true;
}

/** The event kinds a token-scoped triggered ability may name (issue #2364),
 *  keyed by {@link TokenTriggeredEventKind} (`cards/types.ts`) so the two can
 *  never drift — a new member added to the type without a row here (or vice
 *  versa) is a COMPILE ERROR, the same exhaustiveness discipline
 *  `resolveTokenTriggeredAbilities`'s switch and `TOKEN_STATIC_EFFECT_
 *  FACTORIES`'s `Record<TokenStaticEffectKey, …>` use. A type-only import is
 *  fine even though this module otherwise validates raw `unknown` — it costs
 *  nothing at runtime. */
const TOKEN_TRIGGERED_EVENT_KINDS: Record<TokenTriggeredEventKind, true> = {
    PERMANENT_ENTERED: true,
    CREATURE_DIED: true,
    ATTACKERS_DECLARED: true,
    PERMANENT_LEFT: true,
};

/** A token-scoped triggered ability (issue #2364, `EffectTokenSpec.
 *  triggeredAbilities`): a RESTRICTED, JSON-pure descriptor — `id` /
 *  `oracleText` / `event` (one of `TOKEN_TRIGGERED_EVENT_KINDS`) / `effects`
 *  (required — this restricted surface has no `resolve()` escape hatch).
 *  Unlike `isTokenActivatedAbility`, there is no `matches`/`resolve`/`effect`
 *  field to reject in the first place: `TriggeredAbility.matches` is a
 *  REQUIRED closure no JSON-pure literal could supply, so this shape was
 *  never `TriggeredAbility` to begin with — `resolveTokenTriggeredAbilities`
 *  (`cards/tokenTriggeredAbilities.ts`) synthesizes the real ability (always
 *  CR 109.2 self-scoped) from exactly these four fields. The ability's
 *  `effects[]` SHAPE is checked here; its deep ref/purity validity is
 *  checked separately by `validateEffectOpList`'s nested-`createToken` pass,
 *  in the ability's OWN scope (fresh `$source` = the token, `$event` legal
 *  per its own `event`). */
export function isTokenTriggeredAbility(
    value: unknown
): value is TokenTriggeredAbility {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    const a = value as Record<string, unknown>;
    const allowed = new Set([
        "id",
        "oracleText",
        "event",
        "effects",
        "targetRequirement",
    ]);
    if (!Object.keys(a).every((k) => allowed.has(k))) return false;
    if (
        a.targetRequirement !== undefined &&
        !isInlineTargetRequirement(a.targetRequirement)
    ) {
        return false;
    }
    if (typeof a.id !== "string" || a.id.length === 0) return false;
    if (typeof a.oracleText !== "string" || a.oracleText.length === 0) {
        return false;
    }
    if (
        typeof a.event !== "string" ||
        !(a.event in TOKEN_TRIGGERED_EVENT_KINDS)
    ) {
        return false;
    }
    if (!isOpList(a.effects)) return false;
    return true;
}

/** `EffectTokenSpec.entersWith` (CR 111.9/122.1, issue #1210) — counters a
 *  token enters WITH. A non-empty `counters` array of `{ type, count }`,
 *  `count` a full `EffectValue` (resolved by the `createToken` Op executor
 *  at token-creation time — the JSON-purity check here only needs to confirm
 *  it's a well-formed EffectValue, not that it resolves to anything in
 *  particular). Unknown keys rejected (ADR 0045). */
function isEntersWithSpec(value: unknown): boolean {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    const s = value as Record<string, unknown>;
    if (!Object.keys(s).every((k) => k === "counters")) return false;
    if (!("counters" in s)) return true;
    if (!Array.isArray(s.counters) || s.counters.length === 0) return false;
    return s.counters.every((c) => {
        if (typeof c !== "object" || c === null || Array.isArray(c)) {
            return false;
        }
        const entry = c as Record<string, unknown>;
        if (!Object.keys(entry).every((k) => k === "type" || k === "count")) {
            return false;
        }
        if (typeof entry.type !== "string" || entry.type.length === 0) {
            return false;
        }
        return isEffectValue(entry.count);
    });
}

/** `EffectTokenSpec.backFace` (CR 712, issue #1210, ADR 0067) — the JSON-pure
 *  subset of a double-faced token's back face (`EffectCardBackFace`): the
 *  SAME printed-characteristic fields `isEffectTokenSpec` itself accepts,
 *  minus `activatedAbilities` (closures aren't JSON-expressible; a token
 *  whose back face needs an activated ability stays a `resolve()` card).
 *  Unknown keys rejected (ADR 0045). */
function isEffectCardBackFace(value: unknown): boolean {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    const s = value as Record<string, unknown>;
    const allowed = new Set([
        "name",
        "types",
        "subtypes",
        "supertypes",
        "power",
        "toughness",
        "colors",
        "staticAbilities",
        "oracleText",
        "imagePrintId",
    ]);
    if (!Object.keys(s).every((k) => allowed.has(k))) return false;
    if (typeof s.name !== "string" || s.name.length === 0) return false;
    if (
        !Array.isArray(s.types) ||
        s.types.length === 0 ||
        !isStringArray(s.types, TOKEN_CARD_TYPES)
    ) {
        return false;
    }
    if ("subtypes" in s && !isStringArray(s.subtypes)) return false;
    if ("supertypes" in s && !isStringArray(s.supertypes, TOKEN_SUPERTYPES)) {
        return false;
    }
    if ("power" in s && !Number.isInteger(s.power)) return false;
    if ("toughness" in s && !Number.isInteger(s.toughness)) return false;
    if ("colors" in s && !isStringArray(s.colors, TOKEN_COLORS)) return false;
    if ("staticAbilities" in s && !isStringArray(s.staticAbilities)) {
        return false;
    }
    if (
        "oracleText" in s &&
        (typeof s.oracleText !== "string" || s.oracleText.length === 0)
    ) {
        return false;
    }
    if (
        "imagePrintId" in s &&
        (typeof s.imagePrintId !== "string" || s.imagePrintId.length === 0)
    ) {
        return false;
    }
    return true;
}

/** The JSON-pure token spec of a `createToken` Op (issue #847, `EffectTokenSpec`).
 *  Every printed characteristic a token enters with, all plain data — name +
 *  a non-empty types array are required; subtypes / supertypes / P/T / colors /
 *  keyword static abilities / token art / activated abilities are optional.
 *  `staticEffects` is deliberately NOT accepted (its predicates carry
 *  closures — a token needing continuous static effects stays a `resolve()`
 *  card). Unknown keys are rejected: the grammar is frozen (ADR 0045). */
/** CR 208.2 (issue #2384) — a token spec's `power` / `toughness`: any INTEGER
 *  literal, or any non-literal `EffectValue` (a ref / count / … resolved at
 *  token-creation time, sizing an X/X off the script's bindings).
 *
 *  Not plain `isEffectValue`: that one's literal leg is `isPositiveInt`, which
 *  rejects `0` — and a 0/1 Eldrazi Spawn is a real printed token. The integer
 *  leg here is exactly the check this field carried before the widening, so no
 *  previously-valid spec becomes invalid. */
function isTokenPTValue(value: unknown): boolean {
    if (Number.isInteger(value)) return true;
    return typeof value !== "number" && isEffectValue(value);
}

/** CR 107.1c (issue #1421) — a `chooseNumber` Op's `min` / `max`: a
 *  NON-NEGATIVE integer literal, or any non-literal `EffectValue` (a ref /
 *  count / … resolved as the ability resolves, sizing the bound off the
 *  board).
 *
 *  Not plain `isEffectValue`, for the same reason `isTokenPTValue` isn't: that
 *  one's literal leg is `isPositiveInt`, which rejects `0` — and `min: 0` is
 *  the floor every open nomination has (CR 107.1c admits zero), while
 *  `max: 0` is a degenerate-but-legal cap a computed bound can equal anyway.
 *  Negative literals stay rejected — CR 107.1b: "You can't choose a negative
 *  number". */
function isNominationBound(value: unknown): boolean {
    if (typeof value === "number") return isNonNegativeInt(value);
    return isEffectValue(value);
}

function isEffectTokenSpec(value: unknown): boolean {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    const s = value as Record<string, unknown>;
    const allowed = new Set([
        "name",
        "types",
        "subtypes",
        "supertypes",
        "power",
        "toughness",
        "manaCost",
        "colors",
        "staticAbilities",
        "staticEffectKeys",
        "enchant",
        "imagePrintId",
        "activatedAbilities",
        "triggeredAbilities",
        "entersWith",
        "backFace",
        "entersTapped",
        "entersAttacking",
        "crewPowerBonus",
        "saddlePowerBonus",
    ]);
    if (!Object.keys(s).every((k) => allowed.has(k))) return false;
    if (typeof s.name !== "string" || s.name.length === 0) return false;
    // CR 202.1b (issue #8168) — a mana cost the creating effect specifies.
    if ("manaCost" in s && !isManaCost(s.manaCost)) return false;
    if (
        !Array.isArray(s.types) ||
        s.types.length === 0 ||
        !isStringArray(s.types, TOKEN_CARD_TYPES)
    ) {
        return false;
    }
    if ("subtypes" in s && !isStringArray(s.subtypes)) return false;
    if ("supertypes" in s && !isStringArray(s.supertypes, TOKEN_SUPERTYPES)) {
        return false;
    }
    // CR 208.2 (issue #2384) — a full `EffectValue`, not a bare integer: an
    // X/X token sized at RESOLUTION off a ref (Skyclave Apparition's Illusion).
    // A literal number is still the common shape and still accepted —
    // `EffectValue` includes `number`.
    if ("power" in s && !isTokenPTValue(s.power)) return false;
    if ("toughness" in s && !isTokenPTValue(s.toughness)) return false;
    if ("colors" in s && !isStringArray(s.colors, TOKEN_COLORS)) return false;
    if ("staticAbilities" in s && !isStringArray(s.staticAbilities)) {
        return false;
    }
    // issue #3242 — CR 611 static effects named by `TokenStaticEffectKey`.
    if (
        "staticEffectKeys" in s &&
        !(
            isStringArray(s.staticEffectKeys) &&
            (s.staticEffectKeys as string[]).every(isTokenStaticEffectKey)
        )
    ) {
        return false;
    }
    // CR 702.5a — only an Aura has an enchant ability.
    if (
        "enchant" in s &&
        (!isNonEmptyStringArray(s.enchant, TOKEN_CARD_TYPES) ||
            !Array.isArray(s.subtypes) ||
            !s.subtypes.includes("Aura"))
    ) {
        return false;
    }
    if (
        "imagePrintId" in s &&
        (typeof s.imagePrintId !== "string" || s.imagePrintId.length === 0)
    ) {
        return false;
    }
    if ("activatedAbilities" in s) {
        if (
            !Array.isArray(s.activatedAbilities) ||
            s.activatedAbilities.length === 0 ||
            !s.activatedAbilities.every(isTokenActivatedAbility)
        ) {
            return false;
        }
    }
    if ("triggeredAbilities" in s) {
        if (
            !Array.isArray(s.triggeredAbilities) ||
            s.triggeredAbilities.length === 0 ||
            !s.triggeredAbilities.every(isTokenTriggeredAbility)
        ) {
            return false;
        }
    }
    if ("entersWith" in s && !isEntersWithSpec(s.entersWith)) return false;
    if ("backFace" in s && !isEffectCardBackFace(s.backFace)) return false;
    // CR 508.4 (issue #1195) — Satya, Aetherflux Genius's "tapped and
    // attacking" token entry flags.
    if ("entersTapped" in s && !isBoolean(s.entersTapped)) return false;
    if ("entersAttacking" in s && !isBoolean(s.entersAttacking)) return false;
    // CR 702.122b (issue #1863) — the Pilot token's crew-power rider; a
    // positive integer, fail closed on anything else.
    if ("crewPowerBonus" in s && !isPositiveInt(s.crewPowerBonus)) return false;
    if ("saddlePowerBonus" in s && !isPositiveInt(s.saddlePowerBonus))
        return false;
    return true;
}

/** Every FILTERED hand `count` reachable from ONE Op entry's own values
 *  (issue #2150) — the reads whose honesty depends on a preceding CR 701.20a
 *  reveal, which only the ordered pass can see.
 *
 *  Walks the entry generically (so a count nested in a `difference` operand, a
 *  `scaled` value or a divide total is found wherever it hides) but STOPS at
 *  the keys that hold a nested Op LIST or an independently-scoped script:
 *  each of those is re-entered by its own `checkOpListRefs` call with a fresh
 *  `revealedHands`, and walking them here would credit them with a reveal that
 *  sits outside their scope — the same list scoping `revealedBindings` uses.
 *  Unfiltered hand counts are not returned: their cardinality is public
 *  information (CR 402.3) and they need no reveal. */
function filteredHandCounts(
    entry: Record<string, unknown>
): { controller?: unknown }[] {
    const found: { controller?: unknown }[] = [];
    const walk = (value: unknown): void => {
        if (Array.isArray(value)) {
            for (let i = 0; i < value.length; i++) {
                const v = value[i];
                walk(v);
            }
            return;
        }
        if (typeof value !== "object" || value === null) return;
        const o = value as Record<string, unknown>;
        const spec = o.count;
        if (typeof spec === "object" && spec !== null && !Array.isArray(spec)) {
            const c = spec as Record<string, unknown>;
            if (c.zone === "hand" && "filter" in c) {
                found.push({ controller: c.controller });
            }
        }
        const entries2 = Object.entries(o);
        for (let i = 0; i < entries2.length; i++) {
            const [k, v] = entries2[i];
            if (NESTED_SCRIPT_KEYS.has(k)) continue;
            walk(v);
        }
    };
    const entries2 = Object.entries(entry);
    for (let i = 0; i < entries2.length; i++) {
        const [k, v] = entries2[i];
        if (NESTED_SCRIPT_KEYS.has(k)) continue;
        walk(v);
    }
    return found;
}

/** `{ count: { zone, controller | acrossAllPlayers, filter? } }` — SHAPE of the
 *  count construct (ADR 0045). Exactly one player scope: a `controller` player
 *  ref (shape-checked here; any ref inside it is property-checked by the ordered
 *  ref pass) OR `acrossAllPlayers: true` (CR 122 "in all graveyards", issue
 *  #985 — the two are mutually exclusive). */
function isCountValue(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    if (keys.length !== 1 || keys[0] !== "count") return false;
    const spec = (value as { count: unknown }).count;
    if (typeof spec !== "object" || spec === null) return false;
    const s = spec as Record<string, unknown>;
    const allowed = new Set([
        "zone",
        "controller",
        "filter",
        "acrossAllPlayers",
        "smallestAcrossPlayers",
        "times",
        "countTypes",
        "picks",
    ]);
    if (!Object.keys(s).every((k) => allowed.has(k))) return false;
    if (
        s.zone !== "battlefield" &&
        s.zone !== "graveyard" &&
        s.zone !== "library" &&
        s.zone !== "hand"
    ) {
        return false;
    }
    // CR 401 (issue #783) — a `library` count is a pure cardinality read: the
    // zone is hidden (CR 401.2) and no Op makes it public card-by-card, so
    // there is nothing a filter could honestly match.
    if (s.zone === "library" && "filter" in s) return false;
    // CR 402.3 / 701.20a (issue #2150) — a `hand` count DOES admit a filter.
    // The hand is hidden (CR 402.3), but a `reveal { player, zone: "hand" }`
    // earlier in the same script makes it public, and "the number of cards of
    // that color revealed this way" (Darigaaz, the Igniter) counts exactly that
    // public set. Ordering is the card author's obligation — the grammar has no
    // "only after a reveal" predicate, and the alternative (refusing the shape)
    // is what kept the clause unshippable.
    //
    // `countTypes` stays refused on BOTH hidden zones: Delirium (CR 207.2c — an ability word, no CR entry of its own) is a
    // graveyard reading and no card counts card types in a hand or library, so
    // it would ship untested.
    if ((s.zone === "library" || s.zone === "hand") && "countTypes" in s) {
        return false;
    }
    // CR 608.2h (issue #3807) — `picks` narrows the counted set to a
    // picks-family binding ("each land card discarded this way"). Graveyard
    // only, and one named player's: that is the one zone a picks binding
    // survives its own Op, and the all-players scopes name no single
    // graveyard to look the ids up in. `countTypes` is refused rather than
    // shipped untested — no card counts card types among a bound batch.
    if ("picks" in s) {
        if (!isBareRef(s.picks)) return false;
        if (s.zone !== "graveyard") return false;
        if ("countTypes" in s) return false;
        if ("acrossAllPlayers" in s || "smallestAcrossPlayers" in s)
            return false;
    }
    // issue #999 — an optional positive-integer multiplier ("twice the
    // number of …", Price of Progress). A literal only; no ref/X.
    if ("times" in s) {
        if (typeof s.times !== "number" || !Number.isInteger(s.times)) {
            return false;
        }
        if (s.times < 1) return false;
    }
    // CR 122 — `acrossAllPlayers` (issue #985) sums every player's zone and is
    // mutually exclusive with a `controller` (which names ONE player's zone).
    // CR 122 — `smallestAcrossPlayers` (issue #783) takes the MIN over every
    // player's zone ("a library has twenty or fewer cards in it"); like the sum
    // form it names no single player, so it excludes `controller` — and the two
    // all-players forms exclude each other (sum and min are different reads).
    if ("acrossAllPlayers" in s) {
        if (s.acrossAllPlayers !== true) return false;
        if ("controller" in s || "smallestAcrossPlayers" in s) return false;
    } else if ("smallestAcrossPlayers" in s) {
        if (s.smallestAcrossPlayers !== true) return false;
        if ("controller" in s) return false;
    } else if (!isPlayerRef(s.controller)) {
        return false;
    }
    // `hasAbility` / `isAttacking` are honest only on the
    // "battlefield" branch — `countZoneForPlayer` (`gre/effects/interpreter.ts`)
    // reads them via the LIVE `toPermanentFilter`/`requireAbility`/`isAttacking`
    // path there, but falls back to `matchesCardFilter` for the "graveyard" and
    // "hand" branches, which have no ability or combat-role data
    // for a hidden-zone card at all.
    // `manaCostEquals` (issue #1898 finding 3) is the INVERSE gate: honest
    // for the "graveyard"/"hand" branches (`matchesCardFilter` via
    // `getGraveyardCards`/`getHandCards`, both of which carry the printed
    // `cost`) but not "battlefield" (`toPermanentFilter` has no mapping for it).
    if (
        "filter" in s &&
        !isCardFilter(s.filter, {
            allowHasAbility: s.zone === "battlefield",
            allowLiveState: s.zone === "battlefield",
            allowControlledSinceTurnStart: s.zone === "battlefield",
            rejectHiddenZoneFields: s.zone === "battlefield",
            // issue #2713 — "for each OTHER attacking Goblin" (Goblin
            // Piledriver). Same battlefield-only honesty rule as the three
            // above, and honest for the SAME reason: the battlefield branch
            // of `countZoneForPlayer` goes through `toPermanentFilter`, which
            // maps `excludeSource` onto `excludeInstanceIds` with the
            // resolving source's own id — the graveyard branch falls back to
            // `matchesCardFilter`, which has no source identity to compare.
            allowExcludeSource: s.zone === "battlefield",
        })
    ) {
        return false;
    }
    // `isToken` (CR 111.1) and `enteredThisTurn` (CR 400.7) are BATTLEFIELD
    // facts, and `isCardFilter` admits both on every zone because they are
    // plain booleans with no shape to gate on. `matchesCardFilter` — the
    // matcher every non-battlefield branch of `countZoneForPlayer` falls back
    // to — evaluates NEITHER, so on a hidden zone they would validate and then
    // match EVERY card: `{ zone: "hand", filter: { isToken: true } }` counting
    // a whole hand instead of 0. That is the fail-OPEN class this construct's
    // `never` default already guards on the zone axis, and issue #2150 made it
    // newly reachable by admitting a hand filter, so the count refuses them
    // off the battlefield rather than answering wrongly. (A card in hand is
    // never a token — CR 111.7 — and never entered, so the honest answers are
    // constants nobody needs a filter for.)
    if (s.zone !== "battlefield" && "filter" in s) {
        const f = s.filter as Record<string, unknown>;
        if ("isToken" in f || "enteredThisTurn" in f) return false;
    }
    return true;
}

/** `{ X: true }` — SHAPE of the chosen-cost X value construct (issue #852). A
 *  single `X` key holding the literal `true`; carries no other data (the value
 *  is read at resolution from `ctx.getX()`). */
function isXValue(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    return (
        keys.length === 1 &&
        keys[0] === "X" &&
        (value as { X: unknown }).X === true
    );
}

/** `{ counters: { of, type } }` — SHAPE of the counter-count value construct
 *  (issue #1015, CR 122.6). `of` is an object selector (an announced target
 *  slot, the ability-site `$source`, or a permanents-set forEach `$each`) — the
 *  ref inside it is family-checked as an OBJECT position by the ordered ref pass
 *  (the `of` keyHint in `collectRefUses`). `type` is a non-empty counter-kind
 *  string ("fuse", "+1/+1", "charge", …). No other keys are permitted. */
function isCountersValue(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    if (keys.length !== 1 || keys[0] !== "counters") return false;
    const spec = (value as { counters: unknown }).counters;
    if (typeof spec !== "object" || spec === null) return false;
    const s = spec as Record<string, unknown>;
    const allowed = new Set(["of", "type"]);
    if (!Object.keys(s).every((k) => allowed.has(k))) return false;
    if (typeof s.type !== "string" || s.type.length === 0) return false;
    return isObjectSelector(s.of) || isDepartedObjectSelector(s.of);
}

/** True when any value under `node` reads `{ counters: { of: { departed } } }`. */
function readsDepartedCounters(node: unknown): boolean {
    if (typeof node !== "object" || node === null) return false;
    if (
        isCountersValue(node) &&
        isDepartedObjectSelector(
            (node as { counters: { of: unknown } }).counters.of
        )
    )
        return true;
    return Object.values(node).some(readsDepartedCounters);
}

/** `{ kickerCount: true }` — SHAPE of the kicker-count value construct
 *  (CR 702.33 / 702.33e). No parameters — reads the resolving spell's kicker
 *  tally off the stack item. Mirrors `{ X: true }` (isXValue). */
function isKickerCountValue(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    return (
        keys.length === 1 &&
        keys[0] === "kickerCount" &&
        (value as { kickerCount: unknown }).kickerCount === true
    );
}

/** `{ colorsSpentToCast: true }` — SHAPE of the converge value construct
 *  (CR 105.1 / 207.2c, issue #7211). No parameters — reads the resolving
 *  spell's noted mana off the stack item. Mirrors `isKickerCountValue`. */
function isColorsSpentToCastValue(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    return (
        keys.length === 1 &&
        keys[0] === "colorsSpentToCast" &&
        (value as { colorsSpentToCast: unknown }).colorsSpentToCast === true
    );
}

/** `{ additionalCostPaid: "<id>" }` — SHAPE of the per-Kicker payment value construct
 *  (CR 702.33 / 702.33e, ADR 0079). One parameter: the `KickerCost.id` declared
 *  on the card. Reads how many times THAT Kicker was paid off the stack item's
 *  per-Kicker record; `>= 1` is "this Kicker was paid". A non-empty string is
 *  required — an empty id could never match a declared Kicker, so it is an
 *  authoring error, not a fail-closed read. Mirrors `isKickerCountValue`. */
function isAdditionalCostPaidValue(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    if (keys.length !== 1 || keys[0] !== "additionalCostPaid") return false;
    const id = (value as { additionalCostPaid: unknown }).additionalCostPaid;
    return typeof id === "string" && id.length > 0;
}

/** `{ spellKickerCount: { of: { target: n } } }` — SHAPE of the targeted
 *  spell's kicker-count value construct (CR 702.33d). `of` is an announced
 *  target slot ONLY: the resolving spell's own count is `kickerCount`, and a
 *  binding or `$each` names no stack item, so any other selector would read
 *  nothing, silently. No other keys are permitted. */
function isSpellKickerCountValue(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    if (keys.length !== 1 || keys[0] !== "spellKickerCount") return false;
    const spec = (value as { spellKickerCount: unknown }).spellKickerCount;
    if (typeof spec !== "object" || spec === null) return false;
    const s = spec as Record<string, unknown>;
    if (!Object.keys(s).every((k) => k === "of")) return false;
    return isTargetRef(s.of);
}

/** `{ manaValue: { of } }` — SHAPE of the mana-value value construct (CR 202.3,
 *  Overload). `of` is an object selector (an announced target slot, `$source`,
 *  or a permanents-set forEach `$each`) — the ref inside it is family-checked as
 *  an OBJECT position by the ordered ref pass (the `of` keyHint in
 *  `collectRefUses`). No other keys are permitted. Mirrors `isCountersValue`. */
function isManaValueValue(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    if (keys.length !== 1 || keys[0] !== "manaValue") return false;
    const spec = (value as { manaValue: unknown }).manaValue;
    if (typeof spec !== "object" || spec === null) return false;
    const s = spec as Record<string, unknown>;
    if (!Object.keys(s).every((k) => k === "of")) return false;
    return isObjectSelector(s.of);
}

/** A BARE `{ ref: "$name" }` naming a binding (no property path, no `$event`
 *  field) — the `of` of an effect-time `sacrificed` read (issue #11071). */
function isBareSnapshotRef(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    if (keys.length !== 1 || keys[0] !== "ref") return false;
    const ref = (value as { ref: unknown }).ref;
    return (
        typeof ref === "string" &&
        isBindingName(ref) &&
        !ref.startsWith("$event")
    );
}

/** `{ sacrificed: { read, plus?, of? } }` — SHAPE of the sacrifice value
 *  construct (CR 601.2f / 608.2h, issue #2375, seventeenth EffectValue member).
 *  Without `of` it is scoped to the resolving STACK ITEM's own
 *  `additionalSacrificeSnapshot` (the cost sacrifice), so there is nothing to
 *  select. With `of` (issue #11071) it reads an effect-time `sacrifice` Op's
 *  snapshot binding — a bare `{ ref }` the ordered ref pass family-checks as
 *  an object position. `read` is a closed three-member string union; `plus`
 *  is an OPTIONAL non-negative integer literal (0 is legal — it is an offset,
 *  not a count, so `isPositiveInt` would wrongly reject the identity), never a
 *  ref/X/nested value. No other keys are permitted. */
function isSacrificedValue(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    if (keys.length !== 1 || keys[0] !== "sacrificed") return false;
    const spec = (value as { sacrificed: unknown }).sacrificed;
    if (typeof spec !== "object" || spec === null) return false;
    const s = spec as Record<string, unknown>;
    if (
        !Object.keys(s).every((k) => k === "read" || k === "plus" || k === "of")
    ) {
        return false;
    }
    if (s.read !== "manaValue" && s.read !== "power" && s.read !== "toughness")
        return false;
    // CR 608.2h (issue #11071) — `of` names an effect-time `sacrifice` Op's
    // snapshot binding: a BARE `{ ref: "$name" }` only (no property path,
    // no `$event` field), family-checked as an object position by the
    // ordered ref pass, which keys `of` that way.
    if (s.of !== undefined && !isBareSnapshotRef(s.of)) return false;
    if (s.plus === undefined) return true;
    return (
        typeof s.plus === "number" && Number.isInteger(s.plus) && s.plus >= 0
    );
}

/** `{ domain: { of, times? } }` — SHAPE of the Domain ability-word value
 *  construct (CR 702 preamble, issue #1066, ninth EffectValue member). `of`
 *  is a PLAYER selector (`EffectPlayerRef`) — UNLIKE `counters`/`manaValue`'s
 *  object `of`, Domain is a per-PLAYER scalar (Collapsing Borders reads the
 *  firing upkeep's player, not an object). Family-checked as a PLAYER
 *  position by the ordered ref pass (the `keyHint === "domain"` special case
 *  in `collectRefUses`, needed because the bare key name `of` collides with
 *  the OBJECT-family convention `counters`/`manaValue` established for it).
 *  `times` (optional, a positive-int literal) is a fixed scaling factor
 *  mirroring `EffectCountSpec.times` (Wandering Stream's "gain TWO life for
 *  each…"). No other keys are permitted. */
function isDomainValue(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    if (keys.length !== 1 || keys[0] !== "domain") return false;
    const spec = (value as { domain: unknown }).domain;
    if (typeof spec !== "object" || spec === null) return false;
    const s = spec as Record<string, unknown>;
    if (!Object.keys(s).every((k) => k === "of" || k === "times")) {
        return false;
    }
    if ("times" in s && !isPositiveInt(s.times)) return false;
    return isPlayerRef(s.of);
}

/** `{ devotion: { of, color } }` — SHAPE of the Devotion value construct (CR
 *  700.5, issue #2070, tenth `EffectValue` member). `of` is a PLAYER selector
 *  exactly like Domain's; `color` is a required WUBRG literal (no ref grammar
 *  — devotion always names a fixed colour, no shipped card reads a computed
 *  one). No `times` — unlike Domain, no shipped devotion card scales it, so
 *  the field isn't added until one needs it (primitive-reuse discipline). */
function isDevotionValue(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    if (keys.length !== 1 || keys[0] !== "devotion") return false;
    const spec = (value as { devotion: unknown }).devotion;
    if (typeof spec !== "object" || spec === null) return false;
    const s = spec as Record<string, unknown>;
    if (!Object.keys(s).every((k) => k === "of" || k === "color")) {
        return false;
    }
    if (typeof s.color !== "string" || !DEVOTION_COLORS.has(s.color)) {
        return false;
    }
    return isPlayerRef(s.of);
}

/** `{ escaped: { of } }` — SHAPE of the escaped value construct (CR 702.138b,
 *  issue #695). `of` is an object selector (an announced target slot, `$source`,
 *  or a permanents-set forEach `$each`) — family-checked as an OBJECT position
 *  by the ordered ref pass. No other keys are permitted. Mirrors
 *  `isManaValueValue`. */
function isEscapedValue(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    if (keys.length !== 1 || keys[0] !== "escaped") return false;
    const spec = (value as { escaped: unknown }).escaped;
    if (typeof spec !== "object" || spec === null) return false;
    const s = spec as Record<string, unknown>;
    if (!Object.keys(s).every((k) => k === "of")) return false;
    return isObjectSelector(s.of);
}

/** `{ abilityResolutionCount: true }` — SHAPE of the ability-resolution-count
 *  value construct (CR 122 / 603.3, issue #1189). No parameters — reads the
 *  CURRENTLY RESOLVING triggered ability's per-turn tally off the game state
 *  (`SpellContext.getAbilityResolutionCount()`). Mirrors `isKickerCountValue`
 *  / `isXValue` (a single literal-`true` key, no `of` selector — unlike
 *  `counters`/`manaValue`/`domain`, this value is scoped to the resolving
 *  stack item itself, not an announced object or player). */
function isAbilityResolutionCountValue(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    return (
        keys.length === 1 &&
        keys[0] === "abilityResolutionCount" &&
        (value as { abilityResolutionCount: unknown })
            .abilityResolutionCount === true
    );
}

/** `{ lifeGainedThisTurn: { of } }` — SHAPE of the per-turn life-gain value
 *  construct (CR 119.3, issue #1457, twelfth EffectValue member). `of` is a
 *  PLAYER selector (`EffectPlayerRef`) — like `domain`'s, and UNLIKE
 *  `counters`/`manaValue`'s object `of`: life gained is a per-PLAYER scalar.
 *  Family-checked as a PLAYER position by the ordered ref pass (the
 *  `keyHint === "lifeGainedThisTurn"` case in `collectRefUses`, needed for the
 *  same `of`-key collision reason `domain` documents). No other keys are
 *  permitted (no `times` — no card scales this the way Wandering Stream scales
 *  Domain). */
function isLifeGainedThisTurnValue(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    if (keys.length !== 1 || keys[0] !== "lifeGainedThisTurn") return false;
    const spec = (value as { lifeGainedThisTurn: unknown }).lifeGainedThisTurn;
    if (typeof spec !== "object" || spec === null) return false;
    const s = spec as Record<string, unknown>;
    if (!Object.keys(s).every((k) => k === "of")) return false;
    return isPlayerRef(s.of);
}

/** `{ lifeLostThisTurn: { of } }` — SHAPE of the per-turn life-LOSS value
 *  (CR 119.3 / 119.4, issue #3237): the exact twin of
 *  `isLifeGainedThisTurnValue` above — `of` is a PLAYER selector,
 *  family-checked as a PLAYER position by the `keyHint === "lifeLostThisTurn"`
 *  case in `collectRefUses`. No other keys are permitted. */
function isLifeLostThisTurnValue(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    if (keys.length !== 1 || keys[0] !== "lifeLostThisTurn") return false;
    const spec = (value as { lifeLostThisTurn: unknown }).lifeLostThisTurn;
    if (typeof spec !== "object" || spec === null) return false;
    const s = spec as Record<string, unknown>;
    if (!Object.keys(s).every((k) => k === "of")) return false;
    return isPlayerRef(s.of);
}

/** `{ cardsDrawnThisTurn: { of } }` — SHAPE of the per-turn draw-count value
 *  construct (CR 121.1, issue #3240, eighteenth EffectValue member). The exact
 *  twin of `isLifeGainedThisTurnValue` above: `of` is a PLAYER selector
 *  (`EffectPlayerRef`), family-checked as a PLAYER position by the ordered ref
 *  pass (the `keyHint === "cardsDrawnThisTurn"` case in `collectRefUses`,
 *  needed for the same `of`-key collision reason `domain` documents). No other
 *  keys are permitted — no `times`, no `minus`: subtracting is `difference`'s
 *  job (Proft's Eidetic Memory composes the two), and a per-member offset here
 *  would be a second, card-shaped way to spell the same arithmetic. */
function isCardsDrawnThisTurnValue(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    if (keys.length !== 1 || keys[0] !== "cardsDrawnThisTurn") return false;
    const spec = (value as { cardsDrawnThisTurn: unknown }).cardsDrawnThisTurn;
    if (typeof spec !== "object" || spec === null) return false;
    const s = spec as Record<string, unknown>;
    if (!Object.keys(s).every((k) => k === "of")) return false;
    return isPlayerRef(s.of);
}

/** `{ spellsCastThisTurn: { of, colors? } }` — SHAPE of the per-turn cast
 *  count (CR 601.2i): `of` is a PLAYER selector, family-checked as a PLAYER
 *  position by the `keyHint === "spellsCastThisTurn"` case in
 *  `collectRefUses`; `colors`, when present, a non-empty list of distinct
 *  colours (CR 202.2a — the five, never colourless). */
function isSpellsCastThisTurnValue(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    if (keys.length !== 1 || keys[0] !== "spellsCastThisTurn") return false;
    const spec = (value as { spellsCastThisTurn: unknown }).spellsCastThisTurn;
    if (typeof spec !== "object" || spec === null) return false;
    const s = spec as Record<string, unknown>;
    if (!Object.keys(s).every((k) => k === "of" || k === "colors")) {
        return false;
    }
    if (s.colors !== undefined) {
        if (!Array.isArray(s.colors) || s.colors.length === 0) return false;
        if (new Set(s.colors).size !== s.colors.length) return false;
        if (
            !s.colors.every(
                (c) => typeof c === "string" && DEVOTION_COLORS.has(c)
            )
        ) {
            return false;
        }
    }
    return isPlayerRef(s.of);
}

/** `{ nontokenCreaturesToGraveyardThisTurn: { of } }` — SHAPE of the per-turn
 *  "nontoken creatures put into a graveyard" count (CR 700.4). `of` is a
 *  PLAYER selector naming the graveyard's owner, family-checked as a PLAYER
 *  position by the ordered ref pass (the `keyHint === "nontokenCreaturesToGraveyardThisTurn"`
 *  case in `collectRefUses`, for the `of`-key collision reason `domain`
 *  documents). No other keys are permitted. */
function isNontokenCreaturesToGraveyardThisTurnValue(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    if (keys.length !== 1 || keys[0] !== "nontokenCreaturesToGraveyardThisTurn")
        return false;
    const spec = (value as { nontokenCreaturesToGraveyardThisTurn: unknown })
        .nontokenCreaturesToGraveyardThisTurn;
    if (typeof spec !== "object" || spec === null) return false;
    const s = spec as Record<string, unknown>;
    if (!Object.keys(s).every((k) => k === "of")) return false;
    return isPlayerRef(s.of);
}

/** `{ sacrificedThisTurn: { of, filter? } }` — SHAPE of the per-turn
 *  "permanents a player sacrificed" count (CR 701.21a). `of` is a PLAYER
 *  selector, family-checked as a PLAYER position by the ordered ref pass;
 *  `filter` names literal card types / subtypes only, each any-of. */
function isSacrificedThisTurnValue(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    if (keys.length !== 1 || keys[0] !== "sacrificedThisTurn") return false;
    const spec = (value as { sacrificedThisTurn: unknown }).sacrificedThisTurn;
    if (typeof spec !== "object" || spec === null) return false;
    const s = spec as Record<string, unknown>;
    if (!Object.keys(s).every((k) => k === "of" || k === "filter"))
        return false;
    if (s.filter !== undefined) {
        if (typeof s.filter !== "object" || s.filter === null) return false;
        const entries = Object.entries(s.filter);
        const literal = (x: unknown) =>
            typeof x === "string" ||
            (Array.isArray(x) &&
                x.length > 0 &&
                x.every((m) => typeof m === "string"));
        if (
            entries.length === 0 ||
            !entries.every(
                ([k, x]) => (k === "type" || k === "subtype") && literal(x)
            )
        )
            return false;
    }
    return isPlayerRef(s.of);
}

/** `{ creaturesDiedUnderControlThisTurn: { of } }` — SHAPE of the per-turn
 *  "creatures that died under a player's control" count (CR 700.4, 603.10a).
 *  `of` is a PLAYER selector naming the controller, family-checked as a PLAYER
 *  position by the ordered ref pass (the `keyHint === "creaturesDiedUnderControlThisTurn"`
 *  case in `collectRefUses`). No other keys are permitted. */
function isCreaturesDiedUnderControlThisTurnValue(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    if (keys.length !== 1 || keys[0] !== "creaturesDiedUnderControlThisTurn")
        return false;
    const spec = (value as { creaturesDiedUnderControlThisTurn: unknown })
        .creaturesDiedUnderControlThisTurn;
    if (typeof spec !== "object" || spec === null) return false;
    const s = spec as Record<string, unknown>;
    if (!Object.keys(s).every((k) => k === "of")) return false;
    return isPlayerRef(s.of);
}

/** `{ creaturesExiledUnderControlThisTurn: { of } }` — SHAPE of the per-turn
 *  "creatures exiled under a player's control" count (CR 406.2, 603.10a). */
function isCreaturesExiledUnderControlThisTurnValue(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    if (keys.length !== 1 || keys[0] !== "creaturesExiledUnderControlThisTurn")
        return false;
    const spec = (value as { creaturesExiledUnderControlThisTurn: unknown })
        .creaturesExiledUnderControlThisTurn;
    if (typeof spec !== "object" || spec === null) return false;
    const s = spec as Record<string, unknown>;
    if (!Object.keys(s).every((k) => k === "of")) return false;
    return isPlayerRef(s.of);
}

/** `{ opponentsAttackedThisCombat: { of } }` — SHAPE of the "opponents you attacked with a
 *  creature this combat" count (CR 702.121a). `of` is a PLAYER selector,
 *  family-checked as a PLAYER position by the ordered ref pass (the
 *  `keyHint === "opponentsAttackedThisCombat"` case in `collectRefUses`, for the
 *  `of`-key collision reason `domain` documents). No other keys are permitted. */
function isOpponentsAttackedThisCombatValue(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    if (keys.length !== 1 || keys[0] !== "opponentsAttackedThisCombat")
        return false;
    const spec = (value as { opponentsAttackedThisCombat: unknown })
        .opponentsAttackedThisCombat;
    if (typeof spec !== "object" || spec === null) return false;
    const s = spec as Record<string, unknown>;
    if (!Object.keys(s).every((k) => k === "of")) return false;
    return isPlayerRef(s.of);
}

/** `{ speed: { of } }` — SHAPE of a player's speed (CR 702.179f). `of` is a
 *  PLAYER selector, family-checked as a PLAYER position by the ordered ref pass
 *  (the `keyHint === "speed"` case in `collectRefUses`, for the `of`-key
 *  collision reason `domain` documents). No other keys are permitted. */
function isSpeedValue(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    if (keys.length !== 1 || keys[0] !== "speed") return false;
    const spec = (value as { speed: unknown }).speed;
    if (typeof spec !== "object" || spec === null) return false;
    const s = spec as Record<string, unknown>;
    if (!Object.keys(s).every((k) => k === "of")) return false;
    return isPlayerRef(s.of);
}

/** The two values reading the powers of the creatures a player controls. */
const CREATURE_POWER_VALUES = ["greatestPower", "totalPower"] as const;

/** `{ greatestPower: { of, filter? } }` / `{ totalPower: { of, filter? } }` —
 *  SHAPE of the greatest, or the summed, power among the creatures a player
 *  controls (CR 208.1). `of` is a PLAYER selector, family-checked as a PLAYER
 *  position by the ordered ref pass (the `CREATURE_POWER_VALUES` case in
 *  `collectRefUses`); `filter` narrows the battlefield set exactly as a
 *  battlefield `count`'s does. No other keys are permitted. */
function isCreaturePowerValue(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    const key = CREATURE_POWER_VALUES.find((k) => k === keys[0]);
    if (keys.length !== 1 || key === undefined) return false;
    const spec = (value as Record<string, unknown>)[key];
    if (typeof spec !== "object" || spec === null) return false;
    const s = spec as Record<string, unknown>;
    if (!Object.keys(s).every((k) => k === "of" || k === "filter"))
        return false;
    if (
        "filter" in s &&
        !isCardFilter(s.filter, {
            allowLiveState: true,
            rejectHiddenZoneFields: true,
        })
    )
        return false;
    return isPlayerRef(s.of);
}

/** `{ greatestManaValue: { zone, of } }` — SHAPE of the greatest mana value
 *  among the cards in a player's graveyard (CR 202.3 + CR 404.1). `zone` is
 *  `"graveyard"`, the one zone printed; `of` is a PLAYER selector,
 *  family-checked as a PLAYER position by the ordered ref pass (the
 *  `keyHint === "greatestManaValue"` case in `collectRefUses`). No other keys
 *  are permitted. */
function isGreatestManaValueValue(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    if (keys.length !== 1 || keys[0] !== "greatestManaValue") return false;
    const spec = (value as { greatestManaValue: unknown }).greatestManaValue;
    if (typeof spec !== "object" || spec === null) return false;
    const s = spec as Record<string, unknown>;
    if (!Object.keys(s).every((k) => k === "of" || k === "zone")) return false;
    return s.zone === "graveyard" && isPlayerRef(s.of);
}

/** `{ lifeTotal: { of } }` — SHAPE of a player's life total (CR 119.1). `of` is
 *  a PLAYER selector, family-checked as a PLAYER position by the ordered ref
 *  pass (the `keyHint === "lifeTotal"` case in `collectRefUses`, for the
 *  `of`-key collision reason `domain` documents). No other keys are permitted. */
function isLifeTotalValue(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    if (keys.length !== 1 || keys[0] !== "lifeTotal") return false;
    const spec = (value as { lifeTotal: unknown }).lifeTotal;
    if (typeof spec !== "object" || spec === null) return false;
    const s = spec as Record<string, unknown>;
    if (!Object.keys(s).every((k) => k === "of")) return false;
    return isPlayerRef(s.of);
}

/** `{ unspentMana: { of, type } }` — SHAPE of a player's unspent mana of one
 *  type (CR 106.4 + CR 701.10f). `of` is a PLAYER selector, routed like
 *  `playerCounters`'; `type` is one of the six mana types (CR 106.1b). */
function isUnspentManaValue(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    if (keys.length !== 1 || keys[0] !== "unspentMana") return false;
    const spec = (value as { unspentMana: unknown }).unspentMana;
    if (typeof spec !== "object" || spec === null) return false;
    const s = spec as Record<string, unknown>;
    if (!Object.keys(s).every((k) => k === "of" || k === "type")) return false;
    return (
        isPlayerRef(s.of) &&
        typeof s.type === "string" &&
        MANA_POOL_KEYS.has(s.type)
    );
}

/** `{ playerCounters: { of, type } }` — SHAPE of the player-counter read
 *  (CR 122.1, issue #1969, fourteenth EffectValue member). `of` is a PLAYER
 *  selector (`EffectPlayerRef`) — like `domain`'s / `lifeGainedThisTurn`'s and
 *  UNLIKE `counters`/`manaValue`'s object `of`. `type` is a CLOSED vocabulary
 *  (`PLAYER_COUNTER_KINDS`), not the object-counter `counters.type`'s free
 *  string: an object can carry any counter kind, whereas a player carries only
 *  the kinds the engine gives a dedicated `PlayerState` scalar (ADR 0032), so
 *  a typo'd kind must be a validation error rather than a silent zero.
 *  Family-checked as a PLAYER position by the ordered ref pass (the
 *  `keyHint === "playerCounters"` case in `collectRefUses`, needed for the same
 *  `of`-key collision reason `domain` documents). */
function isPlayerCountersValue(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    if (keys.length !== 1 || keys[0] !== "playerCounters") return false;
    const spec = (value as { playerCounters: unknown }).playerCounters;
    if (typeof spec !== "object" || spec === null) return false;
    const t = spec as Record<string, unknown>;
    if (!Object.keys(t).every((k) => k === "of" || k === "type")) return false;
    if (!isPlayerCounterKind(t.type)) return false;
    return isPlayerRef(t.of);
}

/** `{ sum: { of, read, zone, player } }` — SHAPE of the bound-set aggregate
 *  (CR 122 counting / CR 404, issue #3243). All four keys are REQUIRED: `of` is
 *  a BARE PICKS ref (no `.property` — the same `isBarePicksRef` shape
 *  `discard`'s `cards` and `mayPay`'s `manaCostOf` accept), `read` and `zone`
 *  are closed vocabularies naming the characteristic and lookup axes
 *  (`zone`: `BOUND_CARD_ZONES`), and `player` is a PLAYER selector saying whose zone the ids are looked
 *  up in. `of` is family-checked as a PICKS position by the ordered ref pass
 *  (the `keyHint === "sum"` case in `collectRefUses`) — needed because the bare
 *  key `of` means an OBJECT everywhere else in the value grammar
 *  (`counters`/`manaValue`), and a picks binding read as an object snapshot is
 *  exactly the family mismatch that pass exists to catch. */
const BOUND_CARD_ZONES: ReadonlySet<unknown> = new Set([
    "graveyard",
    "hand",
    "library",
    "discarded",
]);

function isSumValue(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    if (keys.length !== 1 || keys[0] !== "sum") return false;
    const spec = (value as { sum: unknown }).sum;
    if (typeof spec !== "object" || spec === null) return false;
    const s = spec as Record<string, unknown>;
    const allowed = ["of", "read", "zone", "player"];
    if (!allowed.every((k) => k in s)) return false;
    if (!Object.keys(s).every((k) => allowed.includes(k))) return false;
    if (s.read !== "manaValue") return false;
    if (!BOUND_CARD_ZONES.has(s.zone)) return false;
    return isBarePicksRef(s.of) && isPlayerRef(s.player);
}

/** `{ setSize: { of } }` — SHAPE of the bound-set cardinality (CR 107.3 /
 *  118.12, issue #3244). `of` is REQUIRED and is a BARE PICKS ref, the same
 *  `isBarePicksRef` shape `sum`'s `of` accepts, and it is family-checked as a
 *  PICKS position by the ordered ref pass (the `keyHint === "setSize"` case in
 *  `collectRefUses`) for `sum`'s reason: the bare key `of` means an OBJECT
 *  everywhere else in the value grammar. */
function isSetSizeValue(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    if (keys.length !== 1 || keys[0] !== "setSize") return false;
    const spec = (value as { setSize: unknown }).setSize;
    if (typeof spec !== "object" || spec === null) return false;
    const s = spec as Record<string, unknown>;
    if (!Object.keys(s).every((k) => k === "of")) return false;
    return isBarePicksRef(s.of);
}

/** `{ boundCount: { of, controller?, owner? } }` — SHAPE of the per-iteration capture
 *  count (CR 608.2h / 701.23h). `of` is a BARE binding ref, family-checked as
 *  an `iterated` position by the ordered ref pass (the `keyHint ===
 *  "boundCount"` case in `collectRefUses`); `controller` and `owner`, when present,
 *  are PLAYER selectors. */
function isBoundCountValue(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    if (keys.length !== 1 || keys[0] !== "boundCount") return false;
    const spec = (value as { boundCount: unknown }).boundCount;
    if (typeof spec !== "object" || spec === null) return false;
    const s = spec as Record<string, unknown>;
    if (
        !Object.keys(s).every(
            (k) => k === "of" || k === "controller" || k === "owner"
        )
    ) {
        return false;
    }
    if (!isBarePicksRef(s.of)) return false;
    return (
        (s.controller === undefined || isPlayerRef(s.controller)) &&
        (s.owner === undefined || isPlayerRef(s.owner))
    );
}

/** A member of the closed player-counter vocabulary (CR 122.1). */
function isPlayerCounterKind(value: unknown): boolean {
    return (
        typeof value === "string" &&
        (PLAYER_COUNTER_KINDS as readonly string[]).includes(value)
    );
}

/** One operand of a `difference` (issue #2006) — a TERMINAL only: a
 *  positive-int literal or a `count`. Deliberately NOT `isEffectValue`: making
 *  the operand check non-recursive is what keeps the value grammar depth-1 and
 *  an expression tree unrepresentable, matching the `EffectDifferenceOperand`
 *  type. A `0`/negative literal is rejected by the same CR 107.1 positive-int
 *  literal rule the rest of the grammar uses — `{ from: 0, minus: v }` would
 *  be a back-door unary negation, which the SIGNED grammar's `negate` (issue
 *  #926) already owns at the one site where it has CR meaning. */
function isDifferenceOperand(value: unknown): boolean {
    return isPositiveInt(value) || isCountValue(value);
}

/** One operand of a `difference` as of issue #3240 — `isDifferenceOperand`
 *  PLUS the per-turn `cardsDrawnThisTurn` tally. Deliberately a SEPARATE
 *  checker rather than a widening of `isDifferenceOperand`, mirroring exactly
 *  why `isScaledOperand` is separate: `isDivideOperand` builds on
 *  `isDifferenceOperand`, and no shipped divide card halves a per-turn tally, so widening the
 *  shared checker would hand division an operand nothing asked for. `X` stays
 *  out of BOTH — the "rejects a NESTED difference" case still rejects
 *  `{ difference: { from: { X: true }, minus: 1 } }`. Still a TERMINAL, never
 *  `isEffectValue`: `cardsDrawnThisTurn` is a leaf read with no nested value
 *  slot, so the grammar stays depth-1. */
function isDifferenceTallyOperand(value: unknown): boolean {
    return (
        isDifferenceOperand(value) ||
        isCardsDrawnThisTurnValue(value) ||
        // A bound characteristic (`$sac.manaValue`) or a bound pick's mana
        // value (`sum`): leaf reads the ordered ref pass checks like every
        // other ref.
        isBoundCharacteristicRef(value) ||
        isSumValue(value)
    );
}

/** `{ ref: "$<binding>.<characteristic>" }` over a binding an earlier Op
 *  declared — never a reserved `$source` / `$event` / target-slot read, which
 *  keeps the cast-time X out of a `difference` as `X` itself is. */
function isBoundCharacteristicRef(value: unknown): boolean {
    if (!isRefValue(value)) return false;
    const match =
        /^(\$[A-Za-z][A-Za-z0-9]*)\.(manaValue|power|toughness)$/.exec(
            (value as { ref: string }).ref
        );
    if (!match) return false;
    const binding = match[1]!;
    return (
        binding !== "$source" && binding !== "$event" && isBindingName(binding)
    );
}

/** `{ difference: { from, minus } }` — SHAPE of the subtraction value construct
 *  (issue #2006, CR 107.1b). Exactly two keys, both required, each a terminal
 *  operand. One operator, two operands, no nesting: this is the entire
 *  subtraction surface of the value grammar and must stay that way (addition
 *  is `isPlusValue`'s own member; a `max` / nested `difference` is a new
 *  design decision with its own issue, not an incremental widening of this
 *  checker). */
function isDifferenceValue(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    if (keys.length !== 1 || keys[0] !== "difference") return false;
    const spec = (value as { difference: unknown }).difference;
    if (typeof spec !== "object" || spec === null) return false;
    const s = spec as Record<string, unknown>;
    if (!Object.keys(s).every((k) => k === "from" || k === "minus")) {
        return false;
    }
    return (
        isDifferenceTallyOperand(s.from) && isDifferenceTallyOperand(s.minus)
    );
}

/** `{ plus: { value, add } }` — SHAPE of the addition value construct
 *  (issue #12359, CR 107.1b): `difference`'s counterpart. Exactly two keys,
 *  both required, each a terminal (`isDifferenceOperand` — a positive-int
 *  literal or a `count`), never `isEffectValue`: a nested `plus`, `difference`
 *  or `X` operand is refused and the grammar stays depth-1, matching the
 *  `EffectPlusValue` type. */
function isPlusValue(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    if (keys.length !== 1 || keys[0] !== "plus") return false;
    const spec = (value as { plus: unknown }).plus;
    if (typeof spec !== "object" || spec === null) return false;
    const s = spec as Record<string, unknown>;
    if (!Object.keys(s).every((k) => k === "value" || k === "add")) {
        return false;
    }
    return isDifferenceOperand(s.value) && isDifferenceOperand(s.add);
}

/** One operand of a `scaled` (issue #2366) — `isDifferenceOperand` PLUS `X`.
 *  Deliberately a SEPARATE checker rather than a widening of
 *  `isDifferenceOperand`: `difference` stays exactly as narrow as issue #2006
 *  shipped it (its own test rejects an `X` operand there), while `scaled`
 *  needs `X` as an operand — "twice X" is its reason to exist. Still a
 *  TERMINAL, never `isEffectValue` — non-recursive, matching
 *  `EffectScaledOperand` (`cards/types.ts`). */
function isScaledOperand(value: unknown): boolean {
    return (
        isPositiveInt(value) ||
        isCountValue(value) ||
        isXValue(value) ||
        // issue #3813 (ADR 0144) — a bare NUMERIC-binding ref ("two cards for
        // each flip" = 2 × `$flips`); its family is checked by the ordered ref
        // pass like every other bare numeric ref.
        isBareRef(value) ||
        // A bound set's size ("2 damage for each of those cards").
        isSetSizeValue(value) ||
        // issue #10361 — or the reserved `$target<N>.power` ("twice its
        // power", Polliwallop): a terminal read of one announced object.
        isTargetStatRef(value)
    );
}

/** `{ ref: "$target<N>.power" | "$target<N>.toughness" }` — SHAPE only, the
 *  numeric twin of {@link isTargetNameRef}. */
function isTargetStatRef(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    return (
        keys.length === 1 &&
        keys[0] === "ref" &&
        typeof (value as { ref: unknown }).ref === "string" &&
        parseTargetStatRef((value as { ref: string }).ref) !== null
    );
}

/** `{ scaled: { value, times } }` — SHAPE of the multiplication value
 *  construct (issue #2366). Exactly two keys, both required: `value` a
 *  terminal operand (`isScaledOperand`), `times` a positive-int literal
 *  multiplier (mirrors `EffectCountSpec.times` / `EffectDomainValue.times` —
 *  issue #999's rule: literal only, never a ref/X/nested value — scaling BY a
 *  variable amount is a different, unimplemented feature, not this one).
 *  Mirrors `isDifferenceValue`'s shape check. */
function isScaledValue(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    if (keys.length !== 1 || keys[0] !== "scaled") return false;
    const spec = (value as { scaled: unknown }).scaled;
    if (typeof spec !== "object" || spec === null) return false;
    const s = spec as Record<string, unknown>;
    if (!Object.keys(s).every((k) => k === "value" || k === "times")) {
        return false;
    }
    if (!isPositiveInt(s.times)) return false;
    return isScaledOperand(s.value);
}

/** One operand of a `divide` — `isDifferenceOperand` PLUS the reserved
 *  `$source.chosenXOnCast` ref (CR 400.7d) and a cost-`sacrificed` read,
 *  matching `EffectDivideOperand`. A
 *  SEPARATE checker so `difference` stays X-free; no other ref is admitted, and
 *  the ordered ref pass still refuses this one at a spell site, which has no
 *  `$source`. Non-recursive: the grammar stays depth-1. */
function isDivideOperand(value: unknown): boolean {
    return (
        isDifferenceOperand(value) ||
        // CR 608.2h — "half the sacrificed creature's power": a leaf read of
        // the cost-sacrifice snapshot, no nested value slot.
        isSacrificedValue(value) ||
        (isRefValue(value) &&
            (value as { ref: string }).ref === SOURCE_CHOSEN_X_ON_CAST_REF)
    );
}

/** `{ divide: { value, by, rounding } }` — SHAPE of the division value
 *  construct (issue #2385, Tamiyo Seasoned Scholar's "half the number of
 *  cards in your library, rounded up"). Exactly three keys, all required:
 *  `value` a terminal operand (`isDivideOperand` — a literal, a count or the
 *  source's cast-time X; a spell's `{ X: true }` stays out, since no shipped
 *  divide card needs one), `by` a positive-int literal divisor (mirrors
 *  `scaled.times`'s literal-only rule), `rounding` the CR 107.1a fractional-
 *  result direction — mandatory, no default (MTG never rounds to nearest or
 *  truncates toward zero; the Oracle text always states the direction).
 *  Mirrors `isDifferenceValue`/`isScaledValue`'s shape check. */
function isDivideValue(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    if (keys.length !== 1 || keys[0] !== "divide") return false;
    const spec = (value as { divide: unknown }).divide;
    if (typeof spec !== "object" || spec === null) return false;
    const s = spec as Record<string, unknown>;
    if (
        !Object.keys(s).every(
            (k) => k === "value" || k === "by" || k === "rounding"
        )
    ) {
        return false;
    }
    if (!isPositiveInt(s.by)) return false;
    if (s.rounding !== "up" && s.rounding !== "down") return false;
    return isDivideOperand(s.value);
}

/** A BASE power/toughness an animation sets (issue #10555): a literal — 0
 *  is legal (the earthbend 0/0), which `isEffectValue`'s positive
 *  literal refuses — or any `EffectValue` read off the game at resolution
 *  (CR 608.2h — "each equal to its mana value"). */
function isBaseStatValue(value: unknown): boolean {
    return isNonNegativeInt(value) || isEffectValue(value);
}

/** A numeric Op parameter (ADR 0045 value grammar): a positive-int literal,
 *  a `ref`, a `count`, the chosen-cost `X`, a `counters` count
 *  on a selected object, a selected object's `manaValue`, a characteristic of the cost-`sacrificed` permanent,
 *  a targeted spell's `spellKickerCount`,
 *  a player's `domain`, an object's `escaped` flag, the resolving triggered ability's `abilityResolutionCount`,
 *  the `difference` or `plus` of two terminals, a
 *  terminal `scaled` by a fixed multiplier, a terminal
 *  `divide`d by a fixed divisor with explicit rounding, or the
 *  `sum` of one characteristic over a bound SET of cards.
 *  Exactly those — one non-nestable subtraction, one non-nestable
 *  addition, one non-nestable multiplication, one non-nestable division, and beyond them no arithmetic
 *  and no expressions. */
function isEffectValue(value: unknown): boolean {
    return (
        isPositiveInt(value) ||
        isRefValue(value) ||
        isCountValue(value) ||
        isXValue(value) ||
        isCountersValue(value) ||
        isKickerCountValue(value) ||
        isColorsSpentToCastValue(value) ||
        isAdditionalCostPaidValue(value) ||
        isSpellKickerCountValue(value) ||
        isManaValueValue(value) ||
        isSacrificedValue(value) ||
        isDomainValue(value) ||
        isDevotionValue(value) ||
        isEscapedValue(value) ||
        isAbilityResolutionCountValue(value) ||
        isLifeGainedThisTurnValue(value) ||
        isLifeLostThisTurnValue(value) ||
        isCardsDrawnThisTurnValue(value) ||
        isSpellsCastThisTurnValue(value) ||
        isNontokenCreaturesToGraveyardThisTurnValue(value) ||
        isCreaturesDiedUnderControlThisTurnValue(value) ||
        isCreaturesExiledUnderControlThisTurnValue(value) ||
        isSacrificedThisTurnValue(value) ||
        isOpponentsAttackedThisCombatValue(value) ||
        isSpeedValue(value) ||
        isCreaturePowerValue(value) ||
        isGreatestManaValueValue(value) ||
        isLifeTotalValue(value) ||
        isUnspentManaValue(value) ||
        isPlayerCountersValue(value) ||
        isDifferenceValue(value) ||
        isPlusValue(value) ||
        isScaledValue(value) ||
        isDivideValue(value) ||
        isSumValue(value) ||
        isSetSizeValue(value) ||
        isBoundCountValue(value)
    );
}

/** `{ ownerOf: { target: n } }` — the owner of a targeted permanent (issue
 *  #3242, CR 108.3 "its owner"). */
function isOwnerOfRef(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    return (
        keys.length === 1 &&
        keys[0] === "ownerOf" &&
        isTargetRef((value as { ownerOf: unknown }).ownerOf)
    );
}

/** A `moveZone` library position (issue #3242, `EffectLibraryPosition`): an
 *  `EffectValue`, `"bottom"`, or `{ beneathTop: N }` — whose N may be a literal
 *  0 (X = 0 is the top), which `isEffectValue`'s positive literal leg refuses. */
function isLibraryPosition(value: unknown): boolean {
    if (value === "bottom") return true;
    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
        const keys = Object.keys(value);
        if (keys.length === 1 && keys[0] === "beneathTop") {
            return isNominationBound(
                (value as { beneathTop: unknown }).beneathTop
            );
        }
    }
    return isEffectValue(value);
}

/** `{ controllerOf: { target: n } }` — the controller of a targeted object
 *  (issue #806, "its controller"). */
function isControllerOfRef(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    return (
        keys.length === 1 &&
        keys[0] === "controllerOf" &&
        isTargetRef((value as { controllerOf: unknown }).controllerOf)
    );
}

/** `{ opponentOf: EffectPlayerRef }` — the controller-relative complement of
 *  an ARBITRARY resolved player ref (issue #1568), generalizing `"opponent"`
 *  (which only ever complements the resolving controller). Recursive: the
 *  wrapped value is itself validated as a full `EffectPlayerRef`, most
 *  commonly `{ controllerOf: { target: n } }` (Fractured Identity — "each
 *  player other than ITS controller"). */
function isOpponentOfRef(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    return (
        keys.length === 1 &&
        keys[0] === "opponentOf" &&
        isPlayerRef((value as { opponentOf: unknown }).opponentOf)
    );
}

/** `"controller" | "opponent" | { target: n } | { controllerOf } |
 *  { opponentOf } | { ref }` (EffectPlayerRef). The ref may be a property ref
 *  (`"$x.controller"`) or — inside a players-set forEach body (issue #807) —
 *  the bare `{ ref: "$each" }`; which of the two is legal WHERE is decided by
 *  the ordered ref pass. */
/** `{ player: EffectPlayerRef }` and nothing else (issue #5410). */
function isPlayerRecipient(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    return (
        keys.length === 1 &&
        keys[0] === "player" &&
        isPlayerRef((value as { player: unknown }).player)
    );
}

/** CR 702.11c / 702.11d / 702.18a — a keyword a player can gain that the
 *  player-target gate (`playerKeywordBarsTargeting`) reads: plain hexproof,
 *  hexproof from a quality `parseHexproofQuality` names (fail-closed), or
 *  shroud. */
function isPlayerKeyword(value: unknown): boolean {
    if (typeof value !== "string") return false;
    return (
        value === HEXPROOF_KEYWORD ||
        value === "shroud" ||
        parseHexproofQuality(value) !== null
    );
}

function isPlayerRef(value: unknown): boolean {
    return (
        value === "controller" ||
        value === "opponent" ||
        isTargetRef(value) ||
        isControllerOfRef(value) ||
        isOwnerOfRef(value) ||
        isOpponentOfRef(value) ||
        isRefValue(value) ||
        isBareRef(value)
    );
}

/** The Pending Choice kinds a `choice` Op may request (issue #805). Typed as
 *  an exhaustive Record over `EffectChoiceKind` so adding a union member
 *  without extending the allow-list (or vice versa) is a compile error. */
const EFFECT_CHOICE_KINDS: Record<EffectChoiceKind, true> = {
    "choose-permanents": true,
    "sacrifice-permanents": true,
    "discard-hand": true,
    "search-library": true,
    "choose-hand-card": true,
    "choose-graveyard-card": true,
    "choose-exile-card": true,
    "choose-library-card": true,
    "pick-source": true,
};

function isEffectChoiceKind(value: unknown): boolean {
    return (
        typeof value === "string" &&
        value in EFFECT_CHOICE_KINDS &&
        EFFECT_CHOICE_KINDS[value as EffectChoiceKind]
    );
}

/** CR 609.7a (issue #5601) — "a source of your choice". The kind and its pool
 *  are one thing: `pick-source` picks from `battlefield-or-stack`, and
 *  nothing else picks from it. The pool is fixed by the rule (every
 *  permanent, every spell on the stack, every other object it names), so the battlefield-pool narrowings
 *  have no reading there; the filter keeps only the two axes the stack side
 *  reads — a literal `color` and `type` — because `toDamageSourceFilter`
 *  (`interpreter.ts`) refuses anything else rather than dropping it; and "a
 *  source" is ONE source. */
function sourcePickErrors(entry: Record<string, unknown>): string[] {
    const sourcePick = entry.kind === "pick-source";
    const sourcePool = entry.zone === "battlefield-or-stack";
    if (!sourcePick && !sourcePool) return [];
    if (sourcePick !== sourcePool)
        return [
            'kind: "pick-source" and zone: "battlefield-or-stack" go together — the source pool (CR 609.7a) is that kind\'s and only that kind\'s',
        ];
    const errors: string[] = [];
    const fieldList = [
        "zoneOwnerId",
        "allControllers",
        "candidates",
        "bindOther",
        "superlative",
        "categories",
        "distinctBy",
    ];
    for (let i = 0; i < fieldList.length; i++) {
        const field = fieldList[i];
        if (entry[field] !== undefined) {
            errors.push(
                `"${field}" is not valid with kind: "pick-source" — its pool is fixed by the rule: every permanent, every spell on the stack and every other object CR 609.7a names`
            );
        }
    }
    const filter = entry.filter;
    if (
        filter !== undefined &&
        (typeof filter !== "object" ||
            filter === null ||
            Object.keys(filter).some((k) => k !== "color" && k !== "type") ||
            ("color" in filter &&
                typeof filter.color !== "string" &&
                !Array.isArray(filter.color)))
    ) {
        errors.push(
            'kind: "pick-source" filters by a literal "color" and/or "type" only'
        );
    }
    if (entry.count !== 1) {
        errors.push(
            'kind: "pick-source" chooses ONE source — "count" must be 1'
        );
    }
    return errors;
}

/** The zones a `choice` Op may pick from — exactly the zones the Pending
 *  Choice submit validator knows how to gate (CR 608.2), plus CR 609.7a's
 *  `battlefield-or-stack` source pool (issue #5601). */
function isChoiceZone(value: unknown): boolean {
    return (
        value === "battlefield" ||
        value === "hand" ||
        value === "library" ||
        value === "graveyard" ||
        value === "exile" ||
        value === "battlefield-or-stack" ||
        value === "hand-or-graveyard"
    );
}

/** CR 400.1 — the two-zone pick ("from your hand or graveyard") is a card
 *  pick out of the zone owner's own hand and graveyard: `choose-graveyard-card`
 *  is its one kind, and the battlefield/library narrowings (another player's
 *  permanents, a revealed set, a ranked stat) have no reading over it. */
function handOrGraveyardPickErrors(entry: Record<string, unknown>): string[] {
    if (entry.zone !== "hand-or-graveyard") return [];
    const errors: string[] = [];
    if (entry.kind !== "choose-graveyard-card")
        errors.push(
            'zone: "hand-or-graveyard" is picked with kind: "choose-graveyard-card" only'
        );
    const fieldList = [
        "allControllers",
        "candidates",
        "bindOther",
        "superlative",
        "categories",
        "distinctBy",
    ];
    for (let i = 0; i < fieldList.length; i++) {
        const field = fieldList[i];
        if (entry[field] !== undefined)
            errors.push(
                `"${field}" is not valid with zone: "hand-or-graveyard" — its pool is the zone owner's own hand and graveyard (CR 400.1)`
            );
    }
    return errors;
}

/** `choice.superlative` — exactly `{ stat, extreme }`, both from their closed
 *  unions. An extra or unknown key is a rejection, never an ignored field: a
 *  restriction that silently drops would widen the candidate list. */
function isChoiceSuperlative(value: unknown): boolean {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    const keys = Object.keys(value);
    if (
        keys.length !== 2 ||
        !keys.includes("stat") ||
        !keys.includes("extreme")
    ) {
        return false;
    }
    const { stat, extreme } = value as { stat: unknown; extreme: unknown };
    return (
        (stat === "power" || stat === "mana-value") &&
        (extreme === "greatest" || extreme === "least")
    );
}

/** True when a `choice` filter pins the pool to creatures and nothing else in
 *  its `type` — the precondition for ranking by power (CR 208.3: only a
 *  creature has power). */
function filterIsCreatureOnly(value: unknown): boolean {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    return (value as Record<string, unknown>).type === "Creature";
}

function isNonEmptyString(value: unknown): boolean {
    return typeof value === "string" && value.length > 0;
}

/** The direction of a `counters` Op (issue #841, CR 122) — put counters on
 *  (`add`) or take them off (`remove`) a permanent. */
function isCounterAction(value: unknown): boolean {
    return value === "add" || value === "remove";
}

/** The JSON-pure `duration` discriminator of a `gainControl` Op (issue #848,
 *  `GainControlDuration`) — "until end of turn" or one of the three "for as
 *  long as" conditions of `ControlChangeCondition`. Absent = an indefinite
 *  reassignment. */
function isGainControlDuration(value: unknown): boolean {
    return (
        value === "until-end-of-turn" ||
        value === "while-you-control-source" ||
        value === "while-source-tapped" ||
        value === "while-source-tapped-and-power-ge"
    );
}

/** CR 707.2's "except" clause on a `createTokenCopy` Op (issue #2339) — the
 *  copiable values the copy effect overrides (Eternalize CR 702.129a: "a 4/4
 *  black Zombie in addition to its other types … with no mana cost"). JSON-pure
 *  (ADR 0046): only literals, no closures. Every key is optional, but the
 *  clause itself must be a non-empty object with NO unknown keys — a typo'd
 *  exception would otherwise ship as a silently-ignored no-op. */
function isCopyExceptClause(value: unknown): boolean {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    const e = value as Record<string, unknown>;
    const known = new Set([
        // CR 707.9b "except its name is X" (issue #8041).
        "name",
        "basePower",
        "baseToughness",
        "colors",
        "additionalSubtypes",
        // CR 707.9b "except he's legendary in addition to his other types".
        "additionalSupertypes",
        // CR 707.2 "except it has haste" (issue #2399).
        "additionalStaticAbilities",
        "noManaCost",
        "imagePrintId",
        // CR 707.9b "except it's an artifact in addition to its other types"
        // (issue #3236).
        "additionalTypes",
        // CR 707.9a "except it has this ability" (issue #7207).
        "additionalActivatedAbilityIds",
    ]);
    const keys = Object.keys(e);
    if (keys.length === 0) return false;
    if (!keys.every((k) => known.has(k))) return false;
    if ("name" in e && (typeof e.name !== "string" || e.name.length === 0)) {
        return false;
    }
    if (
        "additionalSupertypes" in e &&
        (!Array.isArray(e.additionalSupertypes) ||
            e.additionalSupertypes.length === 0 ||
            !isStringArray(e.additionalSupertypes, TOKEN_SUPERTYPES))
    ) {
        return false;
    }
    if ("basePower" in e && typeof e.basePower !== "number") return false;
    if ("baseToughness" in e && typeof e.baseToughness !== "number") {
        return false;
    }
    if ("colors" in e && !isStringArray(e.colors, TOKEN_COLORS)) return false;
    if (
        "additionalSubtypes" in e &&
        (!Array.isArray(e.additionalSubtypes) ||
            e.additionalSubtypes.length === 0 ||
            !e.additionalSubtypes.every(
                (s) => typeof s === "string" && s.length > 0
            ))
    ) {
        return false;
    }
    if (
        "additionalStaticAbilities" in e &&
        (!Array.isArray(e.additionalStaticAbilities) ||
            e.additionalStaticAbilities.length === 0 ||
            !e.additionalStaticAbilities.every(
                (s) => typeof s === "string" && s.length > 0
            ))
    ) {
        return false;
    }
    if (
        "additionalTypes" in e &&
        (!Array.isArray(e.additionalTypes) ||
            e.additionalTypes.length === 0 ||
            !isStringArray(e.additionalTypes, TOKEN_CARD_TYPES))
    ) {
        return false;
    }
    if (
        "additionalActivatedAbilityIds" in e &&
        (!Array.isArray(e.additionalActivatedAbilityIds) ||
            e.additionalActivatedAbilityIds.length === 0 ||
            !e.additionalActivatedAbilityIds.every(
                (s) => typeof s === "string" && s.length > 0
            ))
    ) {
        return false;
    }
    if ("noManaCost" in e && typeof e.noManaCost !== "boolean") return false;
    if (
        "imagePrintId" in e &&
        (typeof e.imagePrintId !== "string" || e.imagePrintId.length === 0)
    ) {
        return false;
    }
    return true;
}

/** The direction of a `tapUntap` Op (issue #842, CR 701.26) — tap or untap a
 *  permanent. */
function isTapUntapAction(value: unknown): boolean {
    return value === "tap" || value === "untap";
}

/** The JSON-pure `destination` discriminator of a `counter` Op (issue #683,
 *  `CounterDestination`) — where a COUNTERED SPELL ends up instead of CR
 *  701.6a's default owner's graveyard. */
function isCounterDestination(value: unknown): boolean {
    return (
        value === "graveyard" ||
        value === "exile" ||
        value === "hand" ||
        value === "library-top"
    );
}

/** The JSON-pure `destination` discriminator of a `moveSpellFromStack` Op
 *  (issue #2605, `SpellStackDestination`) — which of its OWNER's zones a spell
 *  moved off the stack without being countered ends up in. No `"graveyard"`
 *  member: that is `counter`'s destination, and admitting it here would
 *  validate a shape no card wording asks for and no executor branch is tested
 *  against. `"exile"` is airbend's (CR 701.65a). */
function isSpellStackDestination(value: unknown): boolean {
    return (
        value === "hand" ||
        value === "library-top" ||
        value === "library-bottom" ||
        value === "exile"
    );
}

/** The action of a `libraryLook` Op: `"shuffle"` (CR 701.24) or `"look"`
 *  (CR 701.20e — a private look whose window later Ops consume, issue
 *  #11071). Reorder-from-a-look is the `scryReorder` Op. */
function isLibraryLookAction(value: unknown): boolean {
    return value === "shuffle" || value === "look";
}

/** The `destination` of a `scryReorder` Op (issue #885) — where the un-kept
 *  looked-at cards go (the `LibraryDestination` the `orderTop` primitive
 *  accepts): `"library-bottom"` (Scry, CR 701.22), `"graveyard"` (Surveil, CR
 *  701.25) or `"none"` (order-only, Ponder — every card stays on top). */
function isLibraryDestination(value: unknown): boolean {
    return (
        value === "library-bottom" || value === "graveyard" || value === "none"
    );
}

/** CR 400.7d — a `CastProvenanceTest`: only its three keys, each at its one
 *  value, so a misspelt one is refused rather than read as "it was cast". */
function isCastProvenanceTest(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    return Object.entries(value).every(
        ([key, v]) =>
            (key === "by" && v === "you") ||
            (key === "from" && v === "your-hand") ||
            (key === "negated" && v === true)
    );
}

/** The `repeatWhile` of a `mill` Op (issue #7204, Grindstone) — the
 *  `MillRepeatCondition` vocabulary. */
function isMillRepeatCondition(value: unknown): boolean {
    return value === "sharedColor";
}

/** The `destination` of a `lookDistribute` Op (issue #1570, Karn, Scion of
 *  Urza's +1 "exile the other") — the whole `LibraryDestination` vocabulary
 *  plus `"exile"`, which sends each un-kept looked-at card to its owner's
 *  exile, optionally stamped with `counters`. Scoped to `lookDistribute` ONLY:
 *  `scryReorder`'s `orderTop` primitive has no exile leg, so `"exile"` stays
 *  out of `isLibraryDestination`. */
function isLookDistributeDestination(value: unknown): boolean {
    return isLibraryDestination(value) || value === "exile";
}

/** A JSON-pure counter-type → count map (issue #1570, Karn's `counters: {
 *  silver: 1 }` on `lookDistribute`'s exile destination). Mirrors the
 *  `tagCounters: Record<string, number>` shape the graveyard-bound replacement
 *  carries; every value must be a positive number. */
function isCountersMap(value: unknown): boolean {
    if (typeof value !== "object" || value === null || Array.isArray(value))
        return false;
    return Object.entries(value).every(
        ([k, v]) =>
            typeof k === "string" &&
            k.length > 0 &&
            typeof v === "number" &&
            v > 0
    );
}

/** The `destination` of a `digMatchingToHand` Op (issue #1085) — where every
 *  NON-matching revealed card goes: `"exile"` (Desperate Research's "Exile
 *  the rest") or `"graveyard"` (a Surveil-shaped future card). Distinct from
 *  `isLibraryDestination` — this Op has no "stays on library" outcome, so
 *  `"library-bottom"` / `"none"` are not legal here. */
function isDigMatchingDestination(value: unknown): boolean {
    return value === "exile" || value === "graveyard";
}

/** The `pool` candidate-set discriminator of a `rangedTopdeck` Op (issue
 *  #1283) — only `"drawn-this-turn"` today (Sylvan Library's "cards in your
 *  hand drawn this turn"). A single-member enum kept as an explicit check
 *  (not a bare literal comparison inline) so a future second pool shape is a
 *  one-line addition here, mirroring `isRevealScope` / `isLibraryDestination`. */
function isRangedTopdeckPool(value: unknown): boolean {
    return value === "drawn-this-turn";
}

/** The `reveal` scope of a `lookDistribute` Op (CR 701.20a) — makes the look a
 *  PUBLIC reveal: `"window"` reveals the whole looked-at window before the
 *  keep/order choice ("Reveal the top N"), `"kept"` reveals only the cards put
 *  into hand after the pick ("Look at the top N ... you may reveal a card").
 *  Omitted for a purely private look (CR 401.4). */
function isRevealScope(value: unknown): boolean {
    return value === "window" || value === "kept";
}

/** The REQUIRED `keepTo` of a `lookDistribute` Op (issue #2070) — where the
 *  KEPT cards land: `"hand"` (every card shipped before #2070) or
 *  `"library-top"` (Thassa's Oracle) or `"battlefield"` (Aang, at the
 *  Crossroads, issue #3249). No default — the field is required precisely so
 *  a schema-valid card can never silently fall back to the old hard-coded
 *  hand behaviour. */
function isLookDistributeKeepTo(value: unknown): boolean {
    return (
        value === "hand" || value === "library-top" || value === "battlefield"
    );
}

/** The `otherwise` fallback keep of a `lookDistribute` Op — `{ keepTo,
 *  prompt? }` and nothing else ("If you don't, put a card from among them
 *  into your hand"). */
function isLookDistributeOtherwise(value: unknown): boolean {
    if (typeof value !== "object" || value === null || Array.isArray(value))
        return false;
    const entry = value as Record<string, unknown>;
    return (
        Object.keys(entry).every((k) => k === "keepTo" || k === "prompt") &&
        isLookDistributeKeepTo(entry.keepTo) &&
        (entry.prompt === undefined || isNonEmptyString(entry.prompt))
    );
}

/** The `categories` list of a `revealAndCategorize` Op (issue #1364, Atraxa):
 *  a NON-EMPTY ordered array of `{ label, filter }` pairs and nothing else —
 *  `label` a non-empty display string (what the picker shows above the
 *  category), `filter` an ordinary `EffectCardFilter` deciding which revealed
 *  cards belong to it. Kept strict (exactly those two keys, both required) so
 *  the grammar stays frozen, ADR 0045. */
function isPickCategoryList(value: unknown): boolean {
    if (!Array.isArray(value) || value.length === 0) return false;
    return value.every((entry) => {
        if (typeof entry !== "object" || entry === null || Array.isArray(entry))
            return false;
        const keys = Object.keys(entry).sort();
        if (keys.length !== 2 || keys[0] !== "filter" || keys[1] !== "label")
            return false;
        const e = entry as { label: unknown; filter: unknown };
        return isNonEmptyString(e.label) && isCardFilter(e.filter);
    });
}

/** The `keepTo` of a `revealAndCategorize` Op — where the kept cards land:
 *  `"hand"` (Atraxa, the default) or `"exile"` (Portent of Calamity). */
function isCategorizedKeepTo(value: unknown): boolean {
    return value === "hand" || value === "exile";
}

/** The `zone` of a `chooseCategorized` Op (issue #1945) — the already-visible
 *  domain to choose from: the chooser's own hand or own battlefield. Distinct
 *  from `isChoiceZone` (which also allows library/graveyard/exile — zones a
 *  categorized pick from an already-visible set has no use for). */
function isChooseCategorizedZone(value: unknown): boolean {
    return value === "hand" || value === "battlefield";
}

/** The `onPicked` action of a `chooseCategorized` Op (issue #1945) — what
 *  happens to the members actually picked: `"keep"` leaves them exactly where
 *  they are (Noxious Vapors), `"returnToHand"` bounces them via
 *  `SpellContext.returnToHand` (Planar Overlay, CR 400.7 — battlefield
 *  only, enforced by that schema's `check`). */
function isChooseCategorizedOnPicked(value: unknown): boolean {
    return value === "keep" || value === "returnToHand";
}

/** The `sweep` clause of a `chooseCategorized` Op (issue #1945) — every
 *  non-picked zone member (optionally narrowed by `filter`, deliberately a
 *  SEPARATE, possibly broader filter than the categorization domain) is
 *  discarded (CR 701.9, a hand) or sacrificed (CR 701.21a, a battlefield —
 *  issue #3712). Exactly `{ action }` or `{ action, filter }` — kept strict
 *  like `isPickCategoryList` (ADR 0045, the grammar stays frozen). Which
 *  action pairs with which zone is the Op schema's `check`. */
function isChooseCategorizedSweep(value: unknown): boolean {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    const keys = Object.keys(value).sort();
    const shapeOk =
        (keys.length === 1 && keys[0] === "action") ||
        (keys.length === 2 && keys[0] === "action" && keys[1] === "filter");
    if (!shapeOk) return false;
    const v = value as { action: unknown; filter?: unknown };
    if (v.action !== "discard" && v.action !== "sacrifice") return false;
    return v.filter === undefined || isCardFilter(v.filter);
}

/** A destination a `revealTopAndRoute` Op may send a revealed card to
 *  (`RevealRouteDestination`, CR 400.7). `"library"` is absent by design — the
 *  card is already there and putting it back is `scryReorder`'s job. */
function isRevealRouteDestination(value: unknown): boolean {
    return (
        value === "battlefield" ||
        value === "hand" ||
        value === "graveyard" ||
        value === "exile"
    );
}

/** A `revealTopAndRoute` Op's `fallback` (`RevealRouteFallback`): a
 *  destination, or `"stay"` — the non-matching card is left where it is. */
function isRevealRouteFallback(value: unknown): boolean {
    return value === "stay" || isRevealRouteDestination(value);
}

/** Where a `revealUntilMatch` Op may send the revealed cards other than the
 *  match (`RevealUntilRestDestination`): a `RevealRouteDestination`, or
 *  `"shuffleIntoLibrary"` — they stay in the library, shuffled once (CR
 *  701.24a) — or `"libraryBottomRandom"` — they go to its bottom in a random
 *  order (CR 401.4, issue #10561). */
function isRevealUntilRestDestination(value: unknown): boolean {
    return (
        value === "shuffleIntoLibrary" ||
        value === "libraryBottomRandom" ||
        isRevealRouteDestination(value)
    );
}

/** The ordered `routes` list of a `revealTopAndRoute` Op: a non-empty list of
 *  `{ filter, to }` rules, evaluated first-match-wins per revealed card. Mirrors
 *  `isPickCategoryList`'s exact-key discipline so a typo'd field is a
 *  validation failure, not a silently ignored clause. */
function isRevealRouteList(value: unknown): boolean {
    if (!Array.isArray(value) || value.length === 0) return false;
    return value.every((entry) => {
        if (typeof entry !== "object" || entry === null || Array.isArray(entry))
            return false;
        const keys = Object.keys(entry).sort();
        if (keys.length !== 2 || keys[0] !== "filter" || keys[1] !== "to")
            return false;
        const e = entry as { filter: unknown; to: unknown };
        return isCardFilter(e.filter) && isRevealRouteDestination(e.to);
    });
}

/** The `mode` discriminator of a `preventDamage` Op (issue #845 / #1955,
 *  CR 615): the prevention-shield shapes folded here — recipient-scoped
 *  (`next-n`, `all-combat`, `combat-to-and-by`, `next-n-divided`,
 *  `all-to-matching`) and SOURCE-scoped (`all-from-source`,
 *  `all-from-matching`, and `next-from-source` — one event from one chosen
 *  source to one player, issue #5601). */
function isPreventDamageMode(value: unknown): boolean {
    return (
        value === "next-n" ||
        value === "next-from-source" ||
        value === "all-combat" ||
        value === "combat-to-and-by" ||
        value === "all-from-source" ||
        value === "all-from-chosen-source" ||
        value === "all-from-matching" ||
        value === "all-to-matching" ||
        value === "next-n-divided"
    );
}

/** The `match` arm of a RECIPIENT-scoped `preventDamage` shield (CR 615.1a,
 *  issue #3810): `{ controller?: EffectPlayerRef; cardType?: CardType }`, at
 *  least one arm present. A closed vocabulary for the same reason its
 *  source-side twin is one — the matcher runs on the damage path against a
 *  live battlefield instance, where an unknown field would fail OPEN and
 *  silently shield every recipient on the board. */
function isRecipientShieldMatch(value: unknown): boolean {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    const m = value as Record<string, unknown>;
    const keyList = Object.keys(m);
    for (let i = 0; i < keyList.length; i++) {
        const key = keyList[i];
        if (
            key !== "controller" &&
            key !== "cardType" &&
            key !== "sourceColors"
        ) {
            return false;
        }
    }
    if (m.controller !== undefined && !isPlayerRef(m.controller)) return false;
    if (m.sourceColors !== undefined) {
        if (!Array.isArray(m.sourceColors) || m.sourceColors.length === 0) {
            return false;
        }
        if (
            !m.sourceColors.every((c) => SHIELD_MATCH_COLORS.has(c as string))
        ) {
            return false;
        }
    }
    if (
        m.cardType !== undefined &&
        !TOKEN_CARD_TYPES.has(m.cardType as string)
    ) {
        return false;
    }
    return (
        m.controller !== undefined ||
        m.cardType !== undefined ||
        m.sourceColors !== undefined
    );
}

/** The `match` arm of a source-scoped `preventDamage` shield (issue #1955):
 *  `{ colors?: Color[]; cardType?: CardType }`, at least one arm present. Kept
 *  a NARROW purpose-built shape rather than an `EffectCardFilter` on purpose —
 *  the matcher runs on the damage path against a live battlefield instance,
 *  and an unknown filter field there would fail OPEN (silently shielding every
 *  source). A closed vocabulary cannot. */
function isSourceShieldMatch(value: unknown): boolean {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    const m = value as Record<string, unknown>;
    const keyList = Object.keys(m);
    for (let i = 0; i < keyList.length; i++) {
        const key = keyList[i];
        if (key !== "colors" && key !== "cardType") return false;
    }
    if (m.colors !== undefined) {
        if (!Array.isArray(m.colors) || m.colors.length === 0) return false;
        // WUBRG only — CR 202.2: colourless is the ABSENCE of colour, so a
        // "colourless sources" shield is not expressible as a colour match
        // (and `"C"`, which `Color` carries for mana purposes, would silently
        // never match `getColors`' output).
        if (!m.colors.every((c) => SHIELD_MATCH_COLORS.has(c as string))) {
            return false;
        }
    }
    if (
        m.cardType !== undefined &&
        !TOKEN_CARD_TYPES.has(m.cardType as string)
    ) {
        return false;
    }
    return m.colors !== undefined || m.cardType !== undefined;
}

/** CR 201.4a (issue #1085 / #2713) — the printed strengths of a "choose a
 *  card name" restriction: "other than a basic land card name" (Desperate
 *  Research), "a nonland card name" (Cabal Therapy) and "a land card name"
 *  (Petrified Hamlet). */
function isNameRestriction(value: unknown): boolean {
    return (
        value === "no-basic-land" ||
        value === "no-land" ||
        value === "land-only"
    );
}

/** The destination zones a `moveZone` Op may name (EffectMoveZone).
 *  The five zones a one-shot effect addresses (CR 400.7), plus `"library-top"`
 *  — the ORDERED library destination the plain `"library"` zone cannot name:
 *  the `cards`-shape tutor-to-top ("search … then shuffle and put that card on
 *  top", Vampiric Tutor) and the
 *  announced-target shape ("put target creature card from your graveyard on
 *  top of your library", Volrath's Stronghold). */
function isMoveZone(value: unknown): boolean {
    return (
        value === "hand" ||
        value === "library" ||
        value === "library-top" ||
        // CR 401.4 (issue #11071) — the `cards`-shape remainder of a looked-at
        // window, bottomed in a random order. Narrowed to that shape below.
        value === "library-bottom-random" ||
        value === "graveyard" ||
        value === "exile" ||
        value === "battlefield"
    );
}

/** The shared `from` field checker for BOTH `moveZone` non-`target` shapes
 *  (issue #677, #680, #1279) — the four plain zones `MovableZone` covers
 *  (`SpellContext.moveZone`/`moveCardById`'s own zone type). The `cards`-
 *  shape additionally excludes `"exile"` at the `check()` level (issue #677/
 *  #680's zones a `choice` Op can raise a picks binding from never include
 *  exile); the whole-zone bulk shape (issue #1279) accepts all four. */
function isMovableZone(value: unknown): boolean {
    return (
        value === "library" ||
        value === "hand" ||
        value === "graveyard" ||
        value === "exile"
    );
}

/** A non-empty array of `MovableZone` values (issue #1104) — the `moveZone`
 *  FOURTH shape's `fromZones`, one or more zones swept in a single filtered
 *  bulk pass (Lobotomy's "graveyard, hand, and library"). */
function isMovableZoneArray(value: unknown): boolean {
    return (
        Array.isArray(value) &&
        value.length > 0 &&
        value.every((v) => isMovableZone(v))
    );
}

function isBoolean(value: unknown): boolean {
    return typeof value === "boolean";
}

/** `{ negate: <value> }` — SHAPE of the negated-value construct (issue #926,
 *  `EffectNegatedValue`). Wraps ANY plain `EffectValue` (checked via
 *  `isEffectValue`, defined above — so nesting is grammatically impossible:
 *  `isEffectValue` itself never accepts `negate`, only the SIGNED grammar
 *  below does). No other keys are permitted. Unblocks "-X/-X" style pump
 *  amounts driven off a non-negative-by-nature value member (Toxic Deluge's
 *  chosen-cost X, CR 118.4 / 119.4 pay-X-life). */
function isNegatedValue(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    if (keys.length !== 1 || keys[0] !== "negate") return false;
    return isEffectValue((value as { negate: unknown }).negate);
}

/** A SIGNED effect value, for a `pump` Op's P/T amounts. Unlike
 *  `isEffectValue` (whose literal branch is a positive count, CR 107.1), a
 *  pump amount is a signed integer literal — a negative is a shrink (Weakness),
 *  a zero is a one-sided pump (+1/+0) — or a `ref` / `count` / chosen-cost `X` /
 *  `counters` count (all non-negative by nature; Howl from Beyond's +X/+0,
 *  a "+1/+1 per fuse counter" pump) — or a
 *  `negate`-wrapped value member for the negative of one of those
 *  non-negative-by-nature reads (Toxic Deluge's "-X/-X"), or the
 *  `setSize` of a bound set (Myr Battlesphere's "+X/+0" where X
 *  is how many Myr were tapped), or the `sum` over a bound set (a randomly
 *  revealed hand card's mana value as "+X/+X"), or the opponents attacked
 *  this combat (melee's "+1/+1 for each", CR 702.121a), or the life a player
 *  gained this turn (CR 119.3, "+X/+X, where X is the amount of life you
 *  gained this turn"). */
function isSignedEffectValue(value: unknown): boolean {
    if (typeof value === "number") return Number.isInteger(value);
    return (
        isRefValue(value) ||
        isCountValue(value) ||
        isXValue(value) ||
        isCountersValue(value) ||
        isDomainValue(value) ||
        isLifeGainedThisTurnValue(value) ||
        isSetSizeValue(value) ||
        isSumValue(value) ||
        isOpponentsAttackedThisCombatValue(value) ||
        isNegatedValue(value)
    );
}

/** The amount a `loseLife` Op loses: any `EffectValue`, or the opposite of one
 *  (CR 701.10d — doubling a negative life total loses its magnitude). A
 *  negative literal stays rejected: no printed loss is one (CR 107.1b). */
function isLifeLossAmount(value: unknown): boolean {
    return isEffectValue(value) || isNegatedValue(value);
}

/** A `DurationSpec` (issue #840, CR 611.2) — the phase boundary at which a
 *  temporary effect expires, with optional `skip` / `player` qualifiers. */
function isDurationSpec(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const spec = value as Record<string, unknown>;
    const phaseOk =
        spec.phase === "end-of-turn" ||
        spec.phase === "end-of-combat" ||
        spec.phase === "upkeep" ||
        spec.phase === "untap";
    if (!phaseOk) return false;
    if (
        "skip" in spec &&
        !(typeof spec.skip === "number" && Number.isInteger(spec.skip))
    ) {
        return false;
    }
    if (
        "player" in spec &&
        spec.player !== "controller" &&
        spec.player !== "opponent"
    ) {
        return false;
    }
    // Only phase / skip / player are permitted (JSON-pure, ADR 0046).
    return Object.keys(spec).every(
        (k) => k === "phase" || k === "skip" || k === "player"
    );
}

/** `{ ref: "$name" }` — a BARE ref: a single `ref` key holding a binding name
 *  with NO property path. Three positions use the bare shape, each
 *  family-checked by the ordered ref pass: a picks ref (issue #805 — the
 *  instance ids a `choice` Op bound), a player ref to a players-set `$each`
 *  (issue #807), and an object ref to a permanents-set `$each` (issue #807). */
function isBareRef(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    return (
        keys.length === 1 &&
        keys[0] === "ref" &&
        typeof (value as { ref: unknown }).ref === "string" &&
        /^\$[A-Za-z][A-Za-z0-9]*$/.test((value as { ref: string }).ref)
    );
}

/** CR 607.2d (issue #3809) — the reserved `$source.chosenSubtype` ref, SHAPE
 *  only: legal in a subtype position (`EffectCardFilter.subtype`,
 *  `setSubtype.subtypes`) and nowhere else, which the ordered ref pass's
 *  `subtype` kind enforces. */
function isSourceChosenSubtypeRef(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    return (
        keys.length === 1 &&
        keys[0] === "ref" &&
        (value as { ref: unknown }).ref === SOURCE_CHOSEN_SUBTYPE_REF
    );
}

/** Alias for readability at picks positions (`discard.cards`,
 *  `sacrifice.permanents`). */
const isBarePicksRef = isBareRef;

/** The current member of the enclosing `forEach`, by its bare ref. */
function isEachRef(value: unknown): boolean {
    return isBareRef(value) && (value as { ref?: unknown }).ref === "$each";
}

/** CR 611.2b (issue #7295) — `{ kind: "control", filter }` with a plain-object
 *  `PermanentFilter`, the only condition shape `grantCastFromExile` admits. */
function isControlCondition(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const v = value as Record<string, unknown>;
    return (
        v.kind === "control" &&
        typeof v.filter === "object" &&
        v.filter !== null &&
        !Array.isArray(v.filter) &&
        Object.keys(v).length === 2
    );
}

/** `{ exiledWithSource: true }` — SHAPE of the CR 607 linked-exile selector
 *  (issue #783). A single key holding the literal `true`; the cards it names are
 *  read at resolution from `getCardsExiledWith(ctx.sourceInstanceId)`, so it
 *  carries no other data and needs no ref pass. */
/** CR 702.62a (issue #10495) — `{ thisCard: true }`, the resolving ability's
 *  own source card (`EffectThisCardSelector`). */
function isTargetedCardsSelector(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    return (
        keys.length === 1 &&
        keys[0] === "targetedCards" &&
        (value as { targetedCards: unknown }).targetedCards === true
    );
}

function isThisCardSelector(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    return (
        keys.length === 1 &&
        keys[0] === "thisCard" &&
        (value as { thisCard: unknown }).thisCard === true
    );
}

/** CR 607.2a — `{ exiledWithSource: true, types }`, the linked exile pile
 *  narrowed to card types (`EffectExiledWithSourceAbilitySelector`). */
function isTypedExiledWithSourceSelector(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const v = value as Record<string, unknown>;
    return (
        Object.keys(v).length === 2 &&
        v.exiledWithSource === true &&
        isCardTypeList(v.types)
    );
}

function isExiledWithSourceSelector(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    return (
        keys.length === 1 &&
        keys[0] === "exiledWithSource" &&
        (value as { exiledWithSource: unknown }).exiledWithSource === true
    );
}

/** `{ ref: "$event.<field>" }` — a trigger-event ref (ADR 0049, issue #865).
 *  SHAPE only: a single `ref` key holding an `$event.field` string. Site
 *  legality (trigger-only, not a delayed body), field census, and family are
 *  checked by the ordered ref pass. */
function isEventRefValue(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    return (
        keys.length === 1 &&
        keys[0] === "ref" &&
        typeof (value as { ref: unknown }).ref === "string" &&
        /^\$event\.[A-Za-z]+$/.test((value as { ref: string }).ref)
    );
}

/** An object-acting Op's selector (destroy/exile `target`, dealDamage `to`):
 *  an announced target slot, the bare `{ ref: "$each" }` inside a permanents-set
 *  forEach body (issue #807), or a `{ ref: "$event.<field>" }` object field at a
 *  trigger site (issue #865). The ordered ref pass enforces the family and the
 *  trigger-site scope. */
function isObjectSelector(value: unknown): boolean {
    return isTargetRef(value) || isBareRef(value) || isEventRefValue(value);
}

/** CR 303.4 — the enchant clause an `addSubtype` Op grants alongside an
 *  `"Aura"` subtype ("it becomes an Aura with enchant creature"). Fail-closed
 *  in the same posture as every selector above: the exact key set is
 *  enumerated, so a misspelt field (`type`, `player`, `hostId` — the last
 *  being the RESOLVED shape stored on the instance, never the authored one)
 *  is rejected rather than silently dropped into a restriction nothing can
 *  satisfy. `host` is an object selector, resolved to a concrete instance id
 *  at grant time by the interpreter. */
function isEnchantRestrictionSpec(value: unknown): boolean {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    const entries = Object.entries(value);
    if (entries.length === 0) return false;
    for (let i = 0; i < entries.length; i++) {
        const [key, v] = entries[i];
        if (key === "types") {
            if (!isStringArray(v, TOKEN_CARD_TYPES)) return false;
        } else if (key === "players") {
            if (typeof v !== "boolean") return false;
        } else if (key === "host") {
            if (!isObjectSelector(v)) return false;
        } else {
            return false;
        }
    }
    return true;
}

/** CR 404.3 (issue #1967) — the DETERMINISTIC positional graveyard selector
 *  (`{ zone: "graveyard", position: "top" | "bottom", player?, filter? }`),
 *  "the top creature card of your graveyard" (Shallow Grave, Corpse Dance).
 *  Fail-closed: the exact key set is enumerated here, so an unknown/misspelt
 *  field (`owner`, `positionFromTop`, `zones`) is rejected rather than
 *  silently ignored at runtime — the same posture the Op field table itself
 *  takes. `zone` is graveyard-only: no other zone in this engine carries a
 *  meaningful, guaranteed insertion order a positional pick could read (the
 *  library has its OWN positional grammar, and hand/exile are unordered
 *  bags). */
function isZonePositionSelector(value: unknown): boolean {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    const entries = Object.entries(value);
    if (!entries.some(([k]) => k === "zone")) return false;
    if (!entries.some(([k]) => k === "position")) return false;
    return entries.every(([k, v]) => {
        if (k === "zone") return v === "graveyard";
        if (k === "position") return v === "top" || v === "bottom";
        if (k === "player") return isPlayerRef(v);
        if (k === "filter") return isCardFilter(v);
        return false;
    });
}

/** `moveZone`'s `target` field only (issue #1967, extended #1323): the
 *  shared object selector (announced slot / bare ref / `$event` ref), the
 *  positional graveyard selector, OR the linked-exile selector
 *  (`{ exiledWithSource: true }`, issue #1319/#1323's SIXTH shape).
 *  Deliberately NOT folded into `isObjectSelector` — every other
 *  object-acting Op (destroy / exile / dealDamage / pump / counters /
 *  tapUntap) is battlefield-scoped, and widening the shared predicate would
 *  let these shapes validate at all of them and then silently no-op
 *  (fail open). `moveZone` is the one Op with a graveyard-card executor. */
function isMoveZoneTarget(value: unknown): boolean {
    return (
        isObjectSelector(value) ||
        isZonePositionSelector(value) ||
        isExiledWithSourceSelector(value)
    );
}

/** `{ departed: true }` (issue #11428) — the object whose departure fired
 *  the resolving trigger (CR 603.10a / 122.8). Exactly that key, `true`. */
function isDepartedObjectSelector(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    return (
        keys.length === 1 &&
        keys[0] === "departed" &&
        (value as { departed: unknown }).departed === true
    );
}

/** `moveCounters.source` only (issue #11428): a live object to move counters
 *  off (CR 122.5), or the departed object a trigger puts the counters of
 *  (CR 122.8). Not folded into `isObjectSelector`, for the reason
 *  `isMoveZoneTarget` gives. */
function isCounterSource(value: unknown): boolean {
    return isObjectSelector(value) || isDepartedObjectSelector(value);
}

/** `moveZone`'s `entersAs` field (issue #2993) — the complete layer-4 type
 *  line a returning permanent ENTERS with (CR 205.1a / 613.1d): a non-empty
 *  `types` array over the shared card-type vocabulary plus a `subtypes` array,
 *  and NOTHING else.
 *
 *  BOTH keys are REQUIRED: the author states the whole line, since layer 4 cannot
 *  derive the loss of a subtype whose card type stays (an Aura returning as a
 *  non-Aura enchantment). An empty array is the legal, explicit way to say "no
 *  subtypes". */
function isEntryTypeLine(value: unknown): boolean {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    const line = value as Record<string, unknown>;
    if (!("types" in line) || !("subtypes" in line)) return false;
    if (!isNonEmptyStringArray(line.types, TOKEN_CARD_TYPES)) return false;
    if (!isStringArray(line.subtypes)) return false;
    return Object.keys(line).every((k) => k === "types" || k === "subtypes");
}

/** `moveZone`'s `entersAlsoAs` field — the characteristics a returning
 *  permanent enters with ON TOP of its own (CR 205.1b / 613.4b): optional
 *  non-empty `types` (card-type vocabulary) / `subtypes`, optional
 *  non-negative integer `basePower` / `baseToughness`, at least one of them,
 *  and nothing else. */
function isEntryAdditions(value: unknown): boolean {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    const add = value as Record<string, unknown>;
    const keys = Object.keys(add);
    const allowed = ["types", "subtypes", "basePower", "baseToughness"];
    if (keys.length === 0 || !keys.every((k) => allowed.includes(k))) {
        return false;
    }
    if ("types" in add && !isNonEmptyStringArray(add.types, TOKEN_CARD_TYPES)) {
        return false;
    }
    if ("subtypes" in add && !isNonEmptyStringArray(add.subtypes)) {
        return false;
    }
    if ("basePower" in add && !isNonNegativeInt(add.basePower)) return false;
    if ("baseToughness" in add && !isNonNegativeInt(add.baseToughness)) {
        return false;
    }
    return true;
}

/** A ManaCost's numeric pips — WUBRGC + generic + xFactor are non-negative
 *  integers; `X` is a non-negative integer or the variable marker `"X"`. */
const MANA_PIP_KEYS = new Set([
    "W",
    "U",
    "B",
    "R",
    "G",
    "C",
    "generic",
    "xFactor",
]);
/** True if `value` is a CR 601.2f reduction AMOUNT this Op can actually apply
 *  (issue #3340): a `ManaCost` contributing at least one unit of GENERIC mana,
 *  with the VARIABLE `{X}` marker rejected.
 *
 *  Two things are fail-closed here, and both would otherwise validate cleanly
 *  and then silently reduce nothing at runtime:
 *
 *   - `ManaCost.X` doubles as the generic slot when it is a NUMBER and as the
 *     variable `{X}` marker when it is the string `"X"`. A floating reduction
 *     is installed at RESOLUTION, with no cast in progress and therefore no
 *     chosen X to read, so the marker has no value to resolve and
 *     `normalizeManaCost` would fold it in as 0.
 *   - A COLOURED pip is rejected, alone or mixed (`{ generic: 1, U: 1 }`): no
 *     floating reduction prints one. The resolver (`resolveCostReduction`)
 *     would honour it (CR 118.7b/c); the static and self-host sites use it.
 *
 *  Generic can arrive as a numeric `X` or as the `generic` field (which
 *  `normalizeManaCost` folds into the same total), so both count. */
function isFixedGenericReduction(value: unknown): boolean {
    if (!isManaCost(value)) return false;
    const cost = value as Record<string, number | string | undefined>;
    if (typeof cost.X === "string") return false;
    const colorList = ["W", "U", "B", "R", "G", "C"];
    for (let i = 0; i < colorList.length; i++) {
        const color = colorList[i];
        if ((cost[color] ?? 0) !== 0) return false;
    }
    const x = typeof cost.X === "number" ? cost.X : 0;
    const generic = typeof cost.generic === "number" ? cost.generic : 0;
    return x + generic > 0;
}

/** True if `value` is a well-formed `SpellFilter` (issue #3340) — the ordinary
 *  cast selector `spellCastTrigger` already matches against, validated
 *  fail-CLOSED: an unknown key is a rejection, so a typo'd field can never
 *  widen the filter to "every spell" the way a silently-ignored key would.
 *  Five fields, all optional, each a member or non-empty array of members of
 *  the SAME closed vocabularies the token validators use (`TOKEN_CARD_TYPES`
 *  for CR 205 card types, `TOKEN_COLORS` for CR 105 colours); `subtypes` is
 *  free-form text, as it is everywhere else (CR 205.3). An EMPTY object is
 *  rejected: `{}` means "no constraint", which the Op already expresses by
 *  omitting `filter` entirely, and accepting both would give one meaning two
 *  spellings.
 *
 *  `colors: ["C"]` is rejected too, for the same reason a coloured-only
 *  `amount` is: colourless is the ABSENCE of colour (CR 202.2b), never a sixth
 *  colour, so `getColorsFromCost` never emits `"C"` and such a filter could
 *  only ever match NOTHING. The `SpellFilter` spelling for a colourless spell
 *  is `excludeColors: ["W","U","B","R","G"]` — a spell with none of the five.
 *
 *  The key list is not pinned to `SpellFilter` by any guard (unlike
 *  `OP_SCHEMAS` ↔ `SCHEMA_OP_NAMES`), and deliberately needs none: a SIXTH
 *  field added to `SpellFilter` would fail CLOSED here, so every card using it
 *  reds loudly rather than silently widening. */
function isSpellFilter(value: unknown): boolean {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    const entries = Object.entries(value);
    if (entries.length === 0) return false;
    return entries.every(([k, v]) => {
        if (k === "types" || k === "excludeTypes") {
            return isValueOrArray(
                v,
                (m) => typeof m === "string" && TOKEN_CARD_TYPES.has(m)
            );
        }
        if (k === "colors" || k === "excludeColors") {
            return isValueOrArray(
                v,
                (m) =>
                    typeof m === "string" &&
                    TOKEN_COLORS.has(m) &&
                    // CR 202.2b — colourless is the absence of colour, so
                    // `getColorsFromCost` never emits "C" and a filter naming
                    // it matches nothing. Fail closed; the colourless
                    // selector is `excludeColors: [W,U,B,R,G]`.
                    m !== "C"
            );
        }
        if (k === "subtypes") {
            return isValueOrArray(
                v,
                (m) => typeof m === "string" && m.length > 0
            );
        }
        return false;
    });
}

function isManaCost(value: unknown): boolean {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    const entries2 = Object.entries(value);
    for (let i = 0; i < entries2.length; i++) {
        const [k, v] = entries2[i];
        if (k === "X") {
            if (
                v !== "X" &&
                !(typeof v === "number" && Number.isInteger(v) && v >= 0)
            ) {
                return false;
            }
            continue;
        }
        if (!MANA_PIP_KEYS.has(k)) return false;
        if (!(typeof v === "number" && Number.isInteger(v) && v >= 0)) {
            return false;
        }
    }
    return true;
}

/** True if an already-`isManaCost`-validated value contributes at least one
 *  mana pip — `isManaCost({})` alone returns true (an empty object has no
 *  keys to fail on), so a `manaChoices` option of `{}` would otherwise pass
 *  the shape check while producing NO mana, the object-shaped sibling of the
 *  `manaChoices: []` empty-array hazard `gre/rules.ts:1333` documents.
 *  `X: "X"` does not count as a pip here (nothing to add to the pool without
 *  a resolved X value); only a positive numeric pip does. */
function hasManaCostPip(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    return Object.values(value as Record<string, unknown>).some(
        (v) => typeof v === "number" && v > 0
    );
}

/** A full `ManaCost` value for `EffectCardFilter.manaCostEquals`'s exact
 *  structural comparison (issue #1881, ADR 0078 decision 8) — unlike
 *  `isManaCost` right above (the narrower token-ability-cost shape with no
 *  Phyrexian/hybrid pips), this accepts every `ManaCost` key the comparison
 *  folds in (`gre/constants.ts::manaCostsEqual`): WUBRGC + `generic` +
 *  `xFactor` (non-negative integers), `X` (a non-negative integer OR the
 *  variable marker `"X"`), `phyrexian` (a colour-keyed non-negative-integer
 *  map, CR 107.4f), and `hybrid` (an array of two-colour pip pairs, CR
 *  202.1a). Fails CLOSED (returns false) on any unrecognised key or
 *  malformed value, matching every other field in this validator. */
function isManaCostFilterValue(value: unknown): boolean {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    const entries2 = Object.entries(value);
    for (let i = 0; i < entries2.length; i++) {
        const [k, v] = entries2[i];
        if (k === "X") {
            if (
                v !== "X" &&
                !(typeof v === "number" && Number.isInteger(v) && v >= 0)
            ) {
                return false;
            }
            continue;
        }
        if (k === "phyrexian") {
            if (typeof v !== "object" || v === null || Array.isArray(v)) {
                return false;
            }
            const entries3 = Object.entries(v);
            for (let j = 0; j < entries3.length; j++) {
                const [pk, pv] = entries3[j];
                if (!TOKEN_COLORS.has(pk)) return false;
                if (
                    !(typeof pv === "number" && Number.isInteger(pv) && pv >= 0)
                ) {
                    return false;
                }
            }
            continue;
        }
        if (k === "hybrid") {
            if (!Array.isArray(v)) return false;
            const pairList = v;
            for (let j = 0; j < pairList.length; j++) {
                const pair = pairList[j];
                if (!Array.isArray(pair) || pair.length !== 2) return false;
                if (
                    !pair.every(
                        (c) => typeof c === "string" && TOKEN_COLORS.has(c)
                    )
                ) {
                    return false;
                }
            }
            continue;
        }
        if (!MANA_PIP_KEYS.has(k)) return false;
        if (!(typeof v === "number" && Number.isInteger(v) && v >= 0)) {
            return false;
        }
    }
    return true;
}

/** The `mana` field of an `addMana` Op (CR 106.1): a JSON-pure per-colour
 *  amount map — only the five colours + colorless (WUBRGC), at least one entry
 *  (a mana-add producing nothing is meaningless). Each amount is a positive
 *  integer or an `EffectValue` read at resolution (a `count`, a `ref`, …); a
 *  computed amount reading 0 adds nothing. `chosen` is the colour the source
 *  stored as it entered (CR 607.2d). No generic / X / xFactor key. */
const MANA_POOL_KEYS = new Set(["W", "U", "B", "R", "G", "C", "chosen"]);
function isManaPool(value: unknown): boolean {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    const entries = Object.entries(value);
    if (entries.length === 0) return false;
    for (let i = 0; i < entries.length; i++) {
        const [k, v] = entries[i];
        if (!MANA_POOL_KEYS.has(k)) return false;
        if (!isEffectValue(v)) return false;
    }
    return true;
}

/** The `persistsUntil` field of an `addMana` Op (CR 702.189a, issue #3235) —
 *  the produced mana's LIFETIME: `"end-of-combat"` (firebending) or
 *  `"end-of-turn"` (CR 514.2); the closed literal test is what keeps a typo'd
 *  or invented duration from silently validating into a `ManaPersistence`-typed
 *  field the engine would then never honour. */
function isManaPersistence(value: unknown): boolean {
    return value === "end-of-combat" || value === "end-of-turn";
}

/** A `mayPay` permanent leg's `count`: a fixed cardinal (positive int) or a
 *  summed-power threshold `{ minTotalPower: positive int }` (CR 118, Phyrexian
 *  Dreadnought — "sacrifice any number … total power ≥ N"). */
function isSacrificeCount(value: unknown): boolean {
    if (isPositiveInt(value)) return true;
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    const obj = value as Record<string, unknown>;
    if (Object.keys(obj).length !== 1 || !("minTotalPower" in obj)) {
        return false;
    }
    return isPositiveInt(obj.minTotalPower);
}

/** A may-pay's mana leg: `isManaCost` plus guild-hybrid pips ("you may pay {W/B}",
 *  CR 702.101a), which the pool check and the payment settle as a cast's do. */
function isMayPayManaLeg(value: unknown): boolean {
    if (typeof value !== "object" || value === null) return false;
    const { hybrid, ...pips } = value as Record<string, unknown>;
    return (
        isManaCost(pips) &&
        (hybrid === undefined || isManaCostFilterValue({ hybrid }))
    );
}

/** A `mayPay` cost (CR 117.3a / 118.4 / 118.9 / 702.24 / 701.9 / 122.1): a bare
 *  `ManaCost`, or the may-pay leg shape
 *  `{ mana?, life?, permanent?, hand?, energy?, graveyard?, behold? }` (ADR
 *  0079; `behold` is the may-pay-only CR 701.4a leg). At least one leg must be
 *  present. */
function isMayPayCost(value: unknown): boolean {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    const obj = value as Record<string, unknown>;
    const unionKeys = new Set([
        "mana",
        "life",
        "permanent",
        "hand",
        "energy",
        "graveyard",
        "behold",
    ]);
    const isUnion = Object.keys(obj).every((k) => unionKeys.has(k));
    if (isUnion && Object.keys(obj).length > 0) {
        if ("mana" in obj && !isMayPayManaLeg(obj.mana)) return false;
        if (
            "life" in obj &&
            !(
                typeof obj.life === "number" &&
                Number.isInteger(obj.life) &&
                obj.life > 0
            )
        ) {
            return false;
        }
        if ("permanent" in obj) {
            // Permanent leg (CR 701.21 sacrifice / 400.7 return, ADR 0079):
            // all three fields are required — the nested shape is what makes an
            // orphan `count` with no `filter` unrepresentable.
            const p = obj.permanent;
            if (typeof p !== "object" || p === null) return false;
            const perm = p as Record<string, unknown>;
            if (perm.action !== "sacrifice" && perm.action !== "return") {
                return false;
            }
            if (!("filter" in perm) || !("count" in perm)) return false;
            // `count` is either a fixed cardinal (positive int) or a
            // summed-power threshold `{ minTotalPower: positive int }` (CR 118,
            // Phyrexian Dreadnought). JSON-pure either way (ADR 0046).
            if (!isSacrificeCount(perm.count)) return false;
            // A THRESHOLD is a sacrifice-only shape: "return any number of
            // permanents with total power ≥ N" is not a printed cost, and the
            // return path's picker is fixed-count.
            if (typeof perm.count === "object" && perm.action !== "sacrifice") {
                return false;
            }
        }
        if ("hand" in obj) {
            // Hand leg (CR 701.9 discard / 701.13 exile, issue #899 / ADR
            // 0079): fixed cardinals only — no summed-power threshold shape
            // (that's permanent-specific).
            const h = obj.hand;
            if (typeof h !== "object" || h === null) return false;
            const hand = h as Record<string, unknown>;
            if (hand.action !== "discard" && hand.action !== "exile") {
                return false;
            }
            const reqs = hand.requirements;
            if (!Array.isArray(reqs) || reqs.length === 0) return false;
            for (let i = 0; i < reqs.length; i++) {
                const r = reqs[i];
                if (typeof r !== "object" || r === null) return false;
                const req = r as Record<string, unknown>;
                if (!("filter" in req) || !isPositiveInt(req.count)) {
                    return false;
                }
                if (
                    typeof req.filter !== "object" ||
                    req.filter === null ||
                    Array.isArray(req.filter)
                ) {
                    return false;
                }
            }
        }
        if ("energy" in obj) {
            // Energy leg (CR 122.1, issue #1194): fixed positive count only.
            if (!isPositiveInt(obj.energy)) return false;
        }
        if ("graveyard" in obj) {
            // Graveyard leg (CR 118.3 / 118.12): "return" or "exile-chosen"
            // (the positional "exile" action is alternative-cost-only), a card
            // filter object and a fixed positive count.
            const g = obj.graveyard;
            if (typeof g !== "object" || g === null) return false;
            const leg = g as Record<string, unknown>;
            if (
                (leg.action !== "return" && leg.action !== "exile-chosen") ||
                !isPositiveInt(leg.count)
            ) {
                return false;
            }
            if (
                typeof leg.filter !== "object" ||
                leg.filter === null ||
                Array.isArray(leg.filter)
            ) {
                return false;
            }
            // "other than this card" is the flag; the instance list is the
            // interpreter's to write.
            if ("excludeSource" in leg && leg.excludeSource !== true)
                return false;
            if ("excludeInstanceIds" in leg) return false;
            // A may-pay entry carries ONE picker (`requestMayPay`): a
            // graveyard leg beside a permanent or hand leg could never be
            // picked alongside them, so the accept would be unanswerable.
            if ("permanent" in obj || "hand" in obj) return false;
        }
        if ("behold" in obj) {
            // Behold leg (CR 701.4a): a quality filter object and a fixed
            // positive count. Its hand pick is the entry's ONE picker, so it
            // never rides beside a permanent, hand or graveyard leg.
            const b = obj.behold;
            if (typeof b !== "object" || b === null) return false;
            const leg = b as Record<string, unknown>;
            if (!isPositiveInt(leg.count)) return false;
            if (
                typeof leg.filter !== "object" ||
                leg.filter === null ||
                Array.isArray(leg.filter)
            ) {
                return false;
            }
            if ("permanent" in obj || "hand" in obj || "graveyard" in obj)
                return false;
        }
        return true;
    }
    // Bare ManaCost shape (the historical mana-only value).
    return isMayPayManaLeg(value);
}

/** A `mayPay` Op's dynamically-derived mana cost (issue #1150, generalized
 *  #1958): "pay <a base cost> reduced by <a generic amount>", where at least
 *  one of the two isn't knowable at authoring time. A SECOND accepted shape
 *  for `mayPay`'s `cost` field, alongside the static `isMayPayCost` union.
 *
 *  Exactly ONE base source, and it decides which printed shape this is:
 *
 *   - `manaCostOf` — a bare PICKS ref (the object a `choice` Op selected, e.g.
 *     `{ ref: "$picked" }`; the ordered ref pass enforces the picks family,
 *     same position as `moveZone`'s `cards`). Flash, MIR: "pay ITS mana cost
 *     reduced by {2}".
 *   - `mana` — a literal `ManaCost` base. Draco, PLS: "pay {10}. This cost is
 *     reduced by {2} for each basic land type among lands you control."
 *
 *  `reducedBy` is a full `EffectValue` — a plain non-negative integer is the
 *  historical fixed amount, anything else (Draco's `{ domain: { of:
 *  "controller", times: 2 } }`) is resolved at execution time through the same
 *  grammar every numeric Op parameter uses. `isEffectValue` already accepts a
 *  bare number, so the fixed case needs no separate arm. */
function isDynamicMayPayManaCost(value: unknown): boolean {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj);
    if (keys.length !== 2 || !("reducedBy" in obj)) return false;
    // Exactly one base source (the `keys.length === 2` above plus `reducedBy`
    // already forces it to be the only other key).
    if ("manaCostOf" in obj) {
        // A bare picks ref, or an `$event` ref (issue #4335 — a SPELL_CAST
        // trigger's `$event.spell`, "pay that spell's mana cost"), or
        // `$source` ("pay its mana cost", the ability's own source — a bare
        // `$word`, so `isBarePicksRef` admits its shape); the ordered ref
        // pass checks each family.
        if (!isBarePicksRef(obj.manaCostOf) && !isEventRefValue(obj.manaCostOf))
            return false;
    } else if ("mana" in obj) {
        if (!isManaCost(obj.mana)) return false;
    } else {
        return false;
    }
    // A negative fixed amount is nonsense (it would RAISE the cost); every
    // other `EffectValue` is a runtime read the interpreter floors at {0}.
    if (typeof obj.reducedBy === "number") {
        return Number.isInteger(obj.reducedBy) && obj.reducedBy >= 0;
    }
    return isEffectValue(obj.reducedBy);
}

/** A `mayPay` Op's dynamically-derived ENERGY cost (issue #1195): `{
 *  energyEqualTo: EffectValue }` — "pay {E} equal to a runtime amount" (Satya,
 *  Aetherflux Genius — "pay {E} equal to its mana value"). `energyEqualTo`
 *  reuses the EXISTING `EffectValue` grammar wholesale (`isEffectValue`) — no
 *  new value kind — unlike the mana leg's bespoke `manaCostOf` + `reducedBy`
 *  shape. A THIRD accepted shape for `mayPay`'s `cost` field. */
function isDynamicMayPayEnergyCost(value: unknown): boolean {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj);
    if (keys.length !== 1 || !("energyEqualTo" in obj)) return false;
    return isEffectValue(obj.energyEqualTo);
}

/** A `mayPay` Op's dynamically-derived GENERIC-MANA cost (issue #2714): `{
 *  genericEqualTo: EffectValue }` — "pay {1} for each <runtime tally>"
 *  (Circular Logic — "pays {1} for each card in your graveyard"). The exact
 *  twin of `isDynamicMayPayEnergyCost` one resource over: the amount reuses
 *  the EXISTING `EffectValue` grammar wholesale (`isEffectValue`), no new
 *  value kind. A FOURTH accepted shape for `mayPay`'s `cost` field. */
function isDynamicMayPayGenericManaCost(value: unknown): boolean {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj);
    if (keys.length !== 1 || !("genericEqualTo" in obj)) return false;
    return isEffectValue(obj.genericEqualTo);
}

/** `mayPay`'s `cost` field: the static `MayPayCost` union, the
 *  dynamically-derived `{ manaCostOf, reducedBy }` mana shape (issue #1150),
 *  the dynamically-derived `{ energyEqualTo }` energy shape (issue #1195), or
 *  the dynamically-derived `{ genericEqualTo }` generic-mana shape (issue
 *  #2714). */
function isMayPayCostOrDynamic(value: unknown): boolean {
    // Dynamic shapes FIRST: `{ mana, reducedBy }` (issue #1958) shares its
    // `mana` key with the static `CostLegs` mana leg, and only the presence of
    // `reducedBy` tells the two apart — testing the static union first would
    // make the ordering load-bearing on `isMayPayCost` staying strict about
    // unknown keys.
    return (
        isDynamicMayPayManaCost(value) ||
        isDynamicMayPayEnergyCost(value) ||
        isDynamicMayPayGenericManaCost(value) ||
        isMayPayCost(value)
    );
}

/** The relational operators an `if` comparison predicate may use (CR 107). */
const COMPARISON_OPS = new Set(["eq", "ne", "lt", "le", "gt", "ge"]);

/** SHAPE of an `if` predicate (issue #806): a boolean-binding test
 *  (`{ binding }` / `{ not: { binding } }`) or a comparison
 *  (`{ left, op, right }`). Binding EXISTENCE and family are checked by the
 *  ordered ref pass; this only rejects malformed shapes. */
function isPredicate(value: unknown): boolean {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj);
    if (keys.length === 1 && keys[0] === "binding") {
        return isBindingName(obj.binding);
    }
    if (keys.length === 1 && keys[0] === "not") {
        const n = obj.not;
        if (typeof n !== "object" || n === null) return false;
        const nk = Object.keys(n);
        return (
            nk.length === 1 &&
            nk[0] === "binding" &&
            isBindingName((n as { binding: unknown }).binding)
        );
    }
    // picksNonEmpty form (issue #1287) — a single key holding a bare picks
    // ref, checked directly here rather than through `isRefValue`: that
    // predicate admits the BARE shape too since issue #1701 widened it for the
    // numeric binding, so it would accept a `.property` ref in this position,
    // which a picks ref never is (a lone `ref` key whose value is a `$binding`
    // string with no dot). Binding EXISTENCE and family (must be "picks") are checked by
    // the ordered ref pass, like every other predicate form.
    if (keys.length === 1 && keys[0] === "picksNonEmpty") {
        const p = obj.picksNonEmpty;
        if (typeof p !== "object" || p === null) return false;
        const pk = Object.keys(p);
        return (
            pk.length === 1 &&
            pk[0] === "ref" &&
            typeof (p as { ref: unknown }).ref === "string" &&
            /^\$[A-Za-z][A-Za-z0-9]*$/.test((p as { ref: string }).ref)
        );
    }
    // targetIsAnother form (issue #1315, CR 702.165a) — a single key holding
    // an announced-target-slot ref (`isTargetRef`, the same `{ target: n }`
    // shape a `dealDamage`/`destroy` object selector uses).
    if (keys.length === 1 && keys[0] === "targetIsAnother") {
        return isTargetRef(obj.targetIsAnother);
    }
    // hasCityBlessing form (Ascend, CR 702.131b — issue #1460) — a single key
    // holding the player whose city's-blessing designation to read (normally
    // "controller"). A pure player-state predicate, no binding/target/zone.
    if (keys.length === 1 && keys[0] === "hasCityBlessing") {
        return isPlayerRef(obj.hasCityBlessing);
    }
    // hasEnduringStory form (Storied, CR 702.195b) — a single key holding the
    // player whose enduring-story designation to read.
    if (keys.length === 1 && keys[0] === "hasEnduringStory") {
        return isPlayerRef(obj.hasEnduringStory);
    }
    // isActivePlayer form (CR 102.1) — a single key holding the player whose
    // turn it must be ("if it's your turn").
    if (keys.length === 1 && keys[0] === "isActivePlayer") {
        return isPlayerRef(obj.isActivePlayer);
    }
    // landEnteredThisTurn form — Landfall, an ability word (CR 207.2c): a
    // single key holding the player whose per-turn land-entry flag to read
    // (normally "controller"). A pure player-state predicate like the one
    // above.
    if (keys.length === 1 && keys[0] === "landEnteredThisTurn") {
        return isPlayerRef(obj.landEnteredThisTurn);
    }
    // sharesColor form (issue #1955, CR 105.2 / 202.2) — two OBJECT SELECTORS
    // whose live, layer-materialised colours are intersected (Guard Dogs).
    // Binding existence/family is checked by the ordered ref pass below, like
    // every other selector-carrying predicate form.
    if (
        keys.length === 2 &&
        keys.includes("sharesColor") &&
        keys.includes("with")
    ) {
        return isObjectSelector(obj.sharesColor) && isObjectSelector(obj.with);
    }
    // sameColors form (issue #3806, CR 105.2) — the SET-EQUALITY sibling of
    // `sharesColor` right above, sharing its `with` field and its two
    // object-selector positions (Dead Ringers). Binding existence/family is
    // checked by the ordered ref pass below, like every other
    // selector-carrying predicate form.
    if (
        keys.length === 2 &&
        keys.includes("sameColors") &&
        keys.includes("with")
    ) {
        return isObjectSelector(obj.sameColors) && isObjectSelector(obj.with);
    }
    // sharesMostCommonColor form (issue #5409, CR 105.2) — a single key holding
    // one OBJECT SELECTOR compared against the board colour census (Barrin's
    // Unmaking). Binding existence/family is checked by the ordered ref pass
    // below, like every other selector-carrying predicate form.
    if (keys.length === 1 && keys[0] === "sharesMostCommonColor") {
        return isObjectSelector(obj.sharesMostCommonColor);
    }
    // picksMatchFilter form (issue #1343) — a `choice` Op's picks binding
    // (bare picks ref, same shape as `picksNonEmpty`), plus `player` (whose
    // graveyard to resolve the picks against) and `filter` (the card shape
    // to test). Binding EXISTENCE and family are checked by the ordered ref
    // pass, like every other predicate form.
    // `zone` (optional) — where the picks are read; the graveyard by default.
    if (
        keys.includes("picksMatchFilter") &&
        keys.includes("player") &&
        keys.includes("filter") &&
        keys.length === (keys.includes("zone") ? 4 : 3)
    ) {
        return (
            isBareRef(obj.picksMatchFilter) &&
            isPlayerRef(obj.player) &&
            isCardFilter(obj.filter) &&
            (obj.zone === undefined || BOUND_CARD_ZONES.has(obj.zone))
        );
    }
    // targetMatchesGraveyardFilter form (issue #2385) — an OBJECT SELECTOR
    // (announced target slot / `$source` / forEach `$each`), plus `player`
    // (whose graveyard to resolve it against) and `filter` (the card shape
    // to test). The announced-target sibling of `picksMatchFilter` — same
    // three-key shape, just a selector position instead of a bare picks ref.
    if (
        keys.length === 3 &&
        keys.includes("targetMatchesGraveyardFilter") &&
        keys.includes("player") &&
        keys.includes("filter")
    ) {
        return (
            isObjectSelector(obj.targetMatchesGraveyardFilter) &&
            isPlayerRef(obj.player) &&
            isCardFilter(obj.filter)
        );
    }
    // spellRepresentedByCard form (CR 702.99a) — a single literal `true`.
    if (keys.length === 1 && keys[0] === "spellRepresentedByCard") {
        return obj.spellRepresentedByCard === true;
    }
    // castFromZone form (issue #2097, Delayed Blast Fireball) — a single key
    // naming one of the four cast-from zones (CR 601.2a).
    if (keys.length === 1 && keys[0] === "castFromZone") {
        return (
            obj.castFromZone === "hand" ||
            obj.castFromZone === "exile" ||
            obj.castFromZone === "graveyard" ||
            obj.castFromZone === "library"
        );
    }
    // castNotFromZone form (CR 601.2a) — a single key naming the one zone a
    // CAST spell was not cast from ("anywhere other than your hand").
    if (keys.length === 1 && keys[0] === "castNotFromZone") {
        return (
            obj.castNotFromZone === "hand" ||
            obj.castNotFromZone === "exile" ||
            obj.castNotFromZone === "graveyard" ||
            obj.castNotFromZone === "library"
        );
    }
    // enteredCast form (CR 400.7d) — a single key holding the question asked
    // of the entering permanent's cast.
    if (keys.length === 1 && keys[0] === "enteredCast") {
        return isCastProvenanceTest(obj.enteredCast);
    }
    // costVictimMatchesFilter form (issue #6503, Storm Elemental) — a single
    // key holding the card shape to test the cost victim's CR 608.2h snapshot
    // against. No ref, no player: the snapshot rides on the stack item.
    if (keys.length === 1 && keys[0] === "costVictimMatchesFilter") {
        return isCardFilter(obj.costVictimMatchesFilter);
    }
    // boundMatchesFilter form (Minsc & Boo) — a bare ref to an object
    // SNAPSHOT plus the card shape to test its CR 608.2h last-known
    // characteristics against. No `player`: unlike `picksMatchFilter` this
    // form reads no zone at all (a sacrificed token is in none, CR 704.5d).
    if (
        keys.length === 2 &&
        keys.includes("boundMatchesFilter") &&
        keys.includes("filter")
    ) {
        // `excludeSource` reads the snapshot's id against the resolving
        // source ("another Desert") — meaningful on this form.
        return (
            isBareRef(obj.boundMatchesFilter) &&
            isCardFilter(obj.filter, { allowExcludeSource: true })
        );
    }
    // objectMatchesFilter form (issue #1747, Figure of Destiny) — an OBJECT
    // SELECTOR (announced slot / `$source` / forEach `$each`) plus the card
    // shape to test its LIVE, layer-materialised characteristics against. The
    // selector position is what separates it from `boundMatchesFilter`'s bare
    // snapshot ref: this form reads the battlefield now, not a snapshot.
    // CR 608.2h — the optional `lastKnown: true` opt-in (a `$source` that
    // left answers with its last known information) is one more optional key.
    const optionalKeys = ["controlledBy", "lastKnown"].filter((k) =>
        keys.includes(k)
    ).length;
    if (
        keys.length === 2 + optionalKeys &&
        keys.includes("objectMatchesFilter") &&
        keys.includes("filter")
    ) {
        // The interpreter resolves the ref, then hard-requires
        // `target.type === "permanent"` AND battlefield membership before
        // matching — a non-permanent or off-battlefield resolution reads
        // `false` rather than falling through to this filter. So `filter`
        // here is ALWAYS tested against a live battlefield object —
        // `hasAbility` / `isAttacking` are honest here the same
        // way they are for a `forEach { set: "permanents" }` member, and
        // (issue #1898 finding 3) `manaCostEquals` is REJECTED here for the
        // same reason: `toPermanentFilter` (the reader this form actually
        // uses, `interpreter.ts`'s `objectMatchesFilter` branch) has no
        // mapping for it — it would validate but silently match every
        // permanent at runtime.
        return (
            isObjectSelector(obj.objectMatchesFilter) &&
            (obj.controlledBy === undefined || isPlayerRef(obj.controlledBy)) &&
            // Only `$source` has a last known record to read (the stack
            // item's departure-time `sourceLki`).
            (obj.lastKnown === undefined ||
                (obj.lastKnown === true &&
                    isSourceRef(obj.objectMatchesFilter))) &&
            isCardFilter(obj.filter, {
                allowHasAbility: true,
                allowLiveState: true,
                allowControlledSinceTurnStart: true,
                rejectHiddenZoneFields: true,
            })
        );
    }
    // Comparison form.
    if (keys.length !== 3) return false;
    return (
        "left" in obj &&
        "op" in obj &&
        "right" in obj &&
        isEffectValue(obj.left) &&
        typeof obj.op === "string" &&
        COMPARISON_OPS.has(obj.op) &&
        isEffectValue(obj.right)
    );
}

/** An `if` branch — an array of Ops. Deep validity (each Op's schema, refs) is
 *  checked by the recursive branch pass; this only asserts the array shape. */
function isOpList(value: unknown): boolean {
    return Array.isArray(value);
}

/** An `optionChoice` Op's `modes` (issue #849) — SHAPE only: a non-empty array
 *  of `{ label: <non-empty string>, effects: <non-empty Op list> }`. Each
 *  mode's Op-list deep validity (schema, refs, nesting) is checked by the
 *  recursive branch pass, exactly like an `if` branch. CR 700.2 requires at
 *  least one mode. */
function isModeList(value: unknown): boolean {
    if (!Array.isArray(value) || value.length === 0) return false;
    return value.every((mode) => {
        if (typeof mode !== "object" || mode === null || Array.isArray(mode)) {
            return false;
        }
        const m = mode as {
            label?: unknown;
            effects?: unknown;
            id?: unknown;
            color?: unknown;
        };
        // Only `label`, `effects`, the optional `id` and the optional `color`
        // are permitted (grammar frozen, ADR 0045). `color` (issue: QA color-
        // picker redesign) tags a mode that IS a choice of color (CR 105.1) so
        // `PendingChoiceOptions` / `ModeRow` can draw the matching `ManaSymbol`
        // — never itself a new structural construct, just picker metadata.
        const keyList = Object.keys(mode);
        for (let i = 0; i < keyList.length; i++) {
            const key = keyList[i];
            if (
                key !== "label" &&
                key !== "effects" &&
                key !== "id" &&
                key !== "color"
            ) {
                return false;
            }
        }
        return (
            isNonEmptyString(m.label) &&
            Array.isArray(m.effects) &&
            m.effects.length > 0 &&
            (m.id === undefined || isNonEmptyString(m.id)) &&
            (m.color === undefined ||
                (typeof m.color === "string" && TOKEN_COLORS.has(m.color)))
        );
    });
}

/** A `coinFlip` Op's `win` / `loss` branch (issue #851) — SHAPE only: `{ consequence: <non-empty string>,
 *  effects: <Op list> }`. `effects` MAY be the empty list — a deliberate
 *  no-op branch (issue #1367): a card whose flip only does something on ONE
 *  outcome (Mana Crypt — "if you LOSE, deal 3 damage", the win branch does
 *  nothing at all) has no other way to express "nothing happens" under this
 *  frozen grammar, and padding it with a card-shaped placeholder Op is the
 *  workaround this relaxation replaces. Each branch's Op-list deep validity
 *  (schema, refs, nesting) is checked by the recursive schema / ref passes,
 *  exactly like an `optionChoice` mode or an `if` branch — an empty list
 *  trivially passes those (nothing to recurse into). Only `consequence` and
 *  `effects` are permitted (grammar frozen, ADR 0045); `effects` must still
 *  be present as an array (fail-closed — `undefined`/non-array is rejected,
 *  only the LENGTH constraint is relaxed). */
function isCoinFlipBranch(value: unknown): boolean {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    const keyList = Object.keys(value);
    for (let i = 0; i < keyList.length; i++) {
        const key = keyList[i];
        if (key !== "consequence" && key !== "effects") return false;
    }
    const b = value as { consequence?: unknown; effects?: unknown };
    return isNonEmptyString(b.consequence) && Array.isArray(b.effects);
}

/** dealDamage's `to`: an announced target, the current forEach member
 *  (`{ ref: "$each" }`, issue #807), `{ player: <EffectPlayerRef> }`, OR
 *  `{ attackTargetOf: <EffectObjectSelector> }` (issue #3244 — the player or
 *  planeswalker that creature is attacking). */
function isDamageRecipient(value: unknown): boolean {
    if (isObjectSelector(value)) return true;
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    if (keys.length === 1 && keys[0] === "attackTargetOf") {
        return isObjectSelector(
            (value as { attackTargetOf: unknown }).attackTargetOf
        );
    }
    return (
        keys.length === 1 &&
        keys[0] === "player" &&
        isPlayerRef((value as { player: unknown }).player)
    );
}

/** CR 614.9 (issue #3810) — either end of a `redirectDamage` shield: an
 *  object selector or a relative player. Deliberately NOT `isDamageRecipient`
 *  — that one also admits `{ attackTargetOf }`, whose referent is read live at
 *  resolution for ONE damage event, which is not something a turn-scoped
 *  shield can bind. */
function isRedirectEnd(value: unknown): boolean {
    if (isObjectSelector(value)) return true;
    if (typeof value !== "object" || value === null) return false;
    const keys = Object.keys(value);
    return (
        keys.length === 1 &&
        keys[0] === "player" &&
        isPlayerRef((value as { player: unknown }).player)
    );
}

/** `vote.candidates` (CR 701.38b, issue #2071) — a `forEach` PERMANENTS
 *  selector and nothing else. */
function isVoteCandidates(value: unknown): boolean {
    return (
        isForEachSelector(value) &&
        (value as { set: unknown }).set === "permanents"
    );
}

/** The `forEach` construct's set selector (ADR 0045) — `{ set:
 *  "players" }`, `{ set: "permanents", zone: "battlefield", controller?,
 *  owner?, filter?, excludeSource?, excludeTargets?, damagedBySourceThisGame? }`
 *  (`excludeSource` — issue #1957 — drops the resolving ability/spell's own
 *  source from the frozen member set; `excludeTargets` — issue #8187 — drops
 *  its announced targets; `damagedBySourceThisGame` keeps only what that source
 *  has dealt damage to, CR 120.1), `{ set:
 *  "graveyard", controller?, filter? }`, or `{ set: "bound",
 *  ref }`. Unknown keys are rejected (the grammar is frozen; selector SHAPES
 *  may grow like vocabulary, but only by extending this checker). */
function isForEachSelector(value: unknown): boolean {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    const s = value as Record<string, unknown>;
    if (s.set === "players") {
        return Object.keys(s).length === 1;
    }
    // `bound` (ADR 0049, issue #866) — iterate a `string[]` LIST binding.
    // Exactly `{ set, ref }`; `ref` must be a binding name (its family — a list
    // binding — is checked by the ordered ref pass, not here).
    // CR 110.4a — the optional `filter` narrows a list of exiled cards; its
    // pairing with `simultaneous` is the `forEach` check's question.
    if (s.set === "bound") {
        const bAllowed = new Set(["set", "ref", "filter"]);
        if (!Object.keys(s).every((k) => bAllowed.has(k))) return false;
        if ("filter" in s && !isCardFilter(s.filter)) return false;
        return isBindingName(s.ref);
    }
    // A bulk graveyard-set sweep (issue #1056, CR 404) — exactly `{ set,
    // controller?, filter? }`; no `zone` (a graveyard is the only zone this set
    // reads). `$each` binds as a graveyard-card snapshot (the ref pass declares
    // it "snapshot", same as a permanents member).
    if (s.set === "graveyard") {
        const gAllowed = new Set(["set", "controller", "filter"]);
        if (!Object.keys(s).every((k) => gAllowed.has(k))) return false;
        if ("controller" in s && !isPlayerRef(s.controller)) return false;
        if ("filter" in s && !isCardFilter(s.filter)) return false;
        return true;
    }
    // `targets` (issue #1083) — iterate the whole announced target set. No
    // controller/filter — the member set is already exactly what the
    // TargetRequirement picked.
    // `exiledWithSource` (CR 607.2a) — the linked exile pile; exactly
    // `{ set }`, the link alone names the members.
    if (s.set === "targets") {
        // CR 400.7 — `zone` narrows to the announced graveyard cards;
        // `includeSource` adds the source's own graveyard card to them.
        const tAllowed = new Set(["set", "zone", "includeSource"]);
        if (!Object.keys(s).every((k) => tAllowed.has(k))) return false;
        // The source joins the graveyard cards alone — a battlefield sweep
        // has no graveyard source to add.
        if ("includeSource" in s) {
            if (typeof s.includeSource !== "boolean") return false;
            if (s.zone !== "graveyard") return false;
        }
        return !("zone" in s) || s.zone === "graveyard" || s.zone === "stack";
    }
    // CR 607.2a — the optional `filter` narrows the pile ("each creature
    // card exiled with this artifact"), read on the exiled cards.
    if (s.set === "exiledWithSource") {
        if (!Object.keys(s).every((k) => k === "set" || k === "filter")) {
            return false;
        }
        return !("filter" in s) || isCardFilter(s.filter);
    }
    // `eventAttackers` (issue #8166) — exactly `{ set }`; whether the event is
    // in scope is the ordered ref pass's question.
    if (s.set === "eventAttackers") {
        return Object.keys(s).length === 1;
    }
    // `times` (issue #1368) — exactly `{ set, count }`: N repetitions, the
    // count an `EffectValue` (its refs are checked by the ordered ref pass).
    if (s.set === "times") {
        return Object.keys(s).length === 2 && isEffectValue(s.count);
    }
    if (s.set !== "permanents") return false;
    const allowed = new Set([
        "set",
        "zone",
        "controller",
        "owner",
        "filter",
        "excludeSource",
        "excludeTargets",
        "damagedBySourceThisGame",
    ]);
    if (!Object.keys(s).every((k) => allowed.has(k))) return false;
    // CR 110.1 — permanents only exist on the battlefield.
    if (s.zone !== "battlefield") return false;
    if ("controller" in s && !isPlayerRef(s.controller)) return false;
    // CR 108.3 — the owner scope reads the same player refs.
    if ("owner" in s && !isPlayerRef(s.owner)) return false;
    // issue #1957 — reflexive self-exclude (Waterspout Elemental).
    if ("excludeSource" in s && typeof s.excludeSource !== "boolean") {
        return false;
    }
    // issue #8187 — "other" naming the announced target.
    if ("excludeTargets" in s && typeof s.excludeTargets !== "boolean") {
        return false;
    }
    // CR 120.1 — the source's damage history (The Fallen).
    if (
        "damagedBySourceThisGame" in s &&
        typeof s.damagedBySourceThisGame !== "boolean"
    ) {
        return false;
    }
    // `zone` is confirmed "battlefield" above — `hasAbility` reads the LIVE
    // `staticAbilities` array and `isAttacking` (issue #1097 — Tangle's "each
    // attacking creature") reads the live combat-role flag, both via
    // `toPermanentFilter` / `matchesPermanentFilter` here, unlike the
    // graveyard branch above (which has no live battlefield object to read
    // either off of). `manaCostEquals` is rejected here (issue #1898 finding
    // 3) for the mirror-image reason — `toPermanentFilter` has NO mapping for
    // it, so it would validate but silently match every permanent.
    if (
        "filter" in s &&
        !isCardFilter(s.filter, {
            allowHasAbility: true,
            allowLiveState: true,
            allowControlledSinceTurnStart: true,
            rejectHiddenZoneFields: true,
        })
    ) {
        return false;
    }
    return true;
}

/** The only `forEach` body shape a `simultaneous: true` graveyard sweep may
 *  carry (CR 400.7 / 614-batch, issue #1094): a single reanimating `moveZone
 *  { target: { ref: "$each" }, to: "battlefield" }` (an optional `controller`
 *  override — Hymn-of-Rebirth-style redirect). The interpreter bypasses the
 *  normal per-member `runOpList` walk for this construct entirely — it hands
 *  the WHOLE frozen member set to `SpellContext.returnCardSetToBattlefield` in one call — so no other body shape has defined simultaneous
 *  semantics (a multi-Op body would still need per-member sequencing for its
 *  OTHER Ops, which the batch primitive does not model). */
function isSimultaneousReanimationBody(effects: unknown): boolean {
    if (!Array.isArray(effects) || effects.length !== 1) return false;
    const op = effects[0] as Record<string, unknown>;
    if (op.op !== "moveZone" || op.to !== "battlefield") return false;
    const target = op.target as Record<string, unknown> | undefined;
    if (!target || target.ref !== "$each") return false;
    const allowed = new Set(["op", "target", "to", "controller", "tapped"]);
    return Object.keys(op).every((k) => allowed.has(k));
}

/** The `simultaneous: true` body over the linked exile pile (CR 607.2a):
 *  exactly `[{ op: "moveZone", target: { ref: "$each" }, from: "exile", to:
 *  "battlefield" }]`, handed whole to `returnCardSetToBattlefield` with
 *  `fromZone: "exile"`. Without `controller`, "each player returns … all
 *  cards they own" puts each card under its owner's control (CR 110.2a);
 *  with it, "under your control" (CR 110.2). `entersWithCounters` (CR 122.6)
 *  and `entersAlsoAs` (CR 205.1b / 613.4b) are the rest of each member's
 *  entry, threaded to the batch's riders. */
function isSimultaneousExileReturnBody(effects: unknown): boolean {
    if (!Array.isArray(effects) || effects.length !== 1) return false;
    const op = effects[0] as Record<string, unknown>;
    if (op.op !== "moveZone" || op.to !== "battlefield") return false;
    if (op.from !== "exile") return false;
    const target = op.target as Record<string, unknown> | undefined;
    if (!target || target.ref !== "$each") return false;
    const allowed = new Set([
        "op",
        "target",
        "from",
        "to",
        "controller",
        "entersWithCounters",
        "entersAlsoAs",
    ]);
    return Object.keys(op).every((k) => allowed.has(k));
}

/** The only `forEach` body shape a `simultaneous: true` PLAYERS sweep may
 *  carry (CR 101.4, issue #1872): exactly `[{ op: "choice", …, bind: "$b" },
 *  { op: "sacrifice" | "discard", …: { ref: "$b" } }]` — one decision Op, then
 *  one Op applying THAT decision.
 *
 *  Deliberately narrow, and fail-closed, for two reasons the interpreter
 *  depends on. (1) The re-sequencing is choices-then-actions, so anything in
 *  the SECOND half that could itself suspend would push a prompt back in
 *  among the already-applied actions and reintroduce exactly the interleaving
 *  this fixes; `sacrifice` and `discard` are terminal and cannot suspend.
 *  (2) Applying the actions back-to-back is only equivalent to CR 101.4's
 *  "simultaneously" for actions no OTHER player's action can invalidate — a
 *  player sacrificing their own creature or discarding their own card.
 *
 *  What this deliberately does NOT admit: a `moveZone`-to-battlefield body
 *  (Exhume, Show and Tell). Those need every chosen card to ENTER as one
 *  event — a batch-entry primitive, which exists for a graveyard SET
 *  (`returnCardSetToBattlefield`, the sibling shape above) but not for a
 *  per-player CHOICE out of hand or graveyard. Deferring the moves alone
 *  would fix the choice half and still fire N separate entry events. */
function isSimultaneousPlayerChoiceBody(effects: unknown): boolean {
    if (isSimultaneousCategorizedSweepBody(effects)) return true;
    // CR 101.4 — the per-player "unless they pay" arm (may-pays, then damage,
    // under binding-only `if`s); its shape and safety argument live beside
    // the phase split the interpreter re-sequences by (`simultaneousPlayers.ts`).
    if (isSimultaneousPlayerMayPayBody(effects)) return true;
    if (!Array.isArray(effects) || effects.length !== 2) return false;
    const choice = effects[0] as Record<string, unknown>;
    const apply = effects[1] as Record<string, unknown>;
    if (choice.op !== "choice") return false;
    const bind = choice.bind;
    if (typeof bind !== "string") return false;
    const picksRef = (
        apply.op === "sacrifice"
            ? apply.permanents
            : apply.op === "discard"
              ? apply.cards
              : undefined
    ) as Record<string, unknown> | undefined;
    return !!picksRef && picksRef.ref === bind;
}

/** The SECOND `simultaneous: true` PLAYERS body shape (CR 101.4, issue
 *  #3712): exactly `[{ op: "chooseCategorized", …, sweep }]` — one Op that
 *  is both the decision and the action ("each player chooses … a land of each
 *  basic land type, then sacrifices the rest", Global Ruin). The interpreter
 *  splits that ONE Op into its two halves: pass 1 runs every player's
 *  categorized pick, pass 2 every player's `onPicked` + sweep. Admissible for
 *  the same two reasons as the pair above: the applying half (`sacrifice`,
 *  `discard`, `returnToHand`) is terminal and cannot suspend, and each player
 *  acts only on their OWN hand/battlefield, so no player's action can
 *  invalidate another's. Without a `sweep` there is nothing to defer beyond
 *  `onPicked`, but requiring it keeps the shape to the Oracle pattern it was
 *  admitted for (fail-closed). */
function isSimultaneousCategorizedSweepBody(effects: unknown): boolean {
    if (!Array.isArray(effects) || effects.length !== 1) return false;
    const op = effects[0] as Record<string, unknown>;
    return op.op === "chooseCategorized" && op.sweep !== undefined;
}

/** Shape check for `divideIntoPiles`'s `objects` selector (ADR 0053, pile
 *  division) — deliberately its OWN small selector, not `EffectForEachSelector`
 *  (see the type doc): `controller`/`player` are REQUIRED, not optional, since
 *  the divide-piles choice always validates against exactly one zone owner. */
function isPileObjectSelector(value: unknown): boolean {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    const s = value as Record<string, unknown>;
    if (s.set === "permanents") {
        const allowed = new Set(["set", "zone", "controller", "filter"]);
        if (!Object.keys(s).every((k) => allowed.has(k))) return false;
        if (s.zone !== "battlefield") return false;
        if (!isPlayerRef(s.controller)) return false;
        // `zone` is confirmed "battlefield" above — see the matching
        // `isForEachSelector` permanents-branch comment (issue #1097, and
        // issue #1898 finding 3 for `rejectHiddenZoneFields`).
        if (
            "filter" in s &&
            !isCardFilter(s.filter, {
                allowHasAbility: true,
                allowLiveState: true,
                allowControlledSinceTurnStart: true,
                rejectHiddenZoneFields: true,
            })
        ) {
            return false;
        }
        return true;
    }
    if (s.set === "library-top") {
        const allowed = new Set(["set", "player", "count"]);
        if (!Object.keys(s).every((k) => allowed.has(k))) return false;
        return isPlayerRef(s.player) && isEffectValue(s.count);
    }
    if (s.set === "graveyard") {
        const allowed = new Set(["set", "controller", "filter"]);
        if (!Object.keys(s).every((k) => allowed.has(k))) return false;
        if (!isPlayerRef(s.controller)) return false;
        if ("filter" in s && !isCardFilter(s.filter)) return false;
        return true;
    }
    return false;
}

/** The timings a `delayedTrigger` Op may fire at (CR 603.7, ADR 0048) —
 *  exactly the `DelayedTriggerTiming` union the engine's fire path handles. */
const DELAYED_TIMINGS = new Set([
    "next-end-step",
    // "At the beginning of the end step of that player's next turn" (CR
    // 603.7 / 513.1, issue #3812) — player-scoped: requires `targetPlayer`.
    "player-next-turn-end-step",
    "next-end-of-combat",
    "next-draw-step",
    "next-main-phase",
    "next-upkeep",
    // Cleanup-step boundary (CR 603.7 / 514.3a, issue #2472) — fires at the
    // beginning of the next cleanup step, the one step that normally grants no
    // priority (CR 514.3). Firing it opens the 514.3a exception window and an
    // additional cleanup step follows (phases.ts). A phase-boundary timing:
    // rejects both `targetPlayer` and `watch` (checked below).
    "next-cleanup-step",
    // Instance leave-watch (CR 603.7a / 603.10, issue #731) — fires on the
    // watched permanent's PERMANENT_LEFT, not a step boundary. Requires
    // `watch`; rejects `targetPlayer` (checked below).
    "leaves-battlefield",
    // Instance dies-watch (CR 603.7a / 700.4) — the leave-watch narrowed to
    // the watched creature's CREATURE_DIED. Requires `watch`; rejects
    // `targetPlayer`, exactly like `leaves-battlefield`.
    "dies",
    // Indefinite instance leave-watch (CR 603.7a / 603.10, issue #1470) — the
    // same `watch` + PERMANENT_LEFT machinery with NO "this turn" bound: it is
    // excluded from the CLEANUP purge (phases.ts), so it survives end of turn
    // and still fires on a later turn (earthbend N's return clause). Requires
    // `watch`; rejects `targetPlayer`, exactly like its this-turn twin.
    "leaves-battlefield-indefinite",
    // "When you lose control of this creature" (CR 603.7a / 603.7b) — fires
    // when the trigger's controller stops controlling the watched permanent
    // (a control change away, or its departure while theirs); indefinite,
    // single-shot. Requires `watch`; rejects `targetPlayer`.
    "control-lost",
    // Repeating combat-event watch (CR 603.7d / 603.10, issue #884) — fires
    // once per BLOCKERS_CONFIRMED event for the rest of the turn (Battle
    // Cry). Rejects both `targetPlayer` and `watch` (checked below), like the
    // phase-boundary timings — it is not scoped to a player nor one instance.
    "this-turn-creature-blocks",
    // Repeating combat-damage-to-player watch (CR 603.7b, issue #1199) — fires
    // at most once per DAMAGE_DEALT-carrying event batch for the rest of the
    // turn (Forth Eorlingas!). Rejects both `targetPlayer` and `watch`, same
    // shape as "this-turn-creature-blocks".
    "this-turn-creature-deals-combat-damage-to-player",
    // Repeating combat-event watch, "UNTIL YOUR NEXT TURN" bound rather than
    // "this turn" (CR 606 / 603.7a / 506.2, issue #2385) — fires once per
    // attacker in an ATTACKERS_DECLARED batch that attacks the instance's
    // controller, for the rest of THIS turn AND the whole intervening
    // opponent turn (Tamiyo, Seasoned Scholar's +2). Same repeating SHAPE as
    // "this-turn-creature-blocks" (stays queued after firing, its body may
    // read `$event` — checked below) but purged at the controller's own
    // next-turn start instead of CLEANUP (`gre/phases.ts` advanceTurn).
    // Rejects both `targetPlayer` and `watch`, same shape as
    // "this-turn-creature-blocks".
    "until-next-turn-creature-attacks-you",
    // Its batch twin on the attacking side (CR 508.3b, issue #8166): one firing
    // per declaration naming the creatures that attack a player, read by
    // `forEach { set: "eventAttackers" }` (Garruk, Curse Breaker's −4). Rejects
    // both `targetPlayer` and `watch`.
    "until-next-turn-creatures-attack-your-opponents",
    // Instance unblocked-attack watch (CR 603.7a / 509.1h) — fires on the
    // WATCHED permanent's ATTACKER_UNBLOCKED event ("This turn, when target
    // creature you control attacks and isn't blocked, …", Delif's Cone /
    // Cube). Instance-scoped like the leave-watches: requires `watch`, rejects
    // `targetPlayer`, dequeued by firing, purged at CLEANUP (the "this turn"
    // bound, CR 514.2).
    "attacks-unblocked",
    // Instance becomes-blocked-by watch (CR 509.3d, issue #3809) — fires once
    // per creature blocking the WATCHED permanent ("Whenever this creature
    // becomes blocked by a creature of that color this turn", Zombie Boa).
    // Instance-scoped (requires `watch`, rejects `targetPlayer`) but
    // REPEATING like "this-turn-creature-blocks" — its body reads the live
    // `$event` (checked below) — and purged at CLEANUP. The only timing that
    // accepts `blockerColors`.
    "becomes-blocked-by",
    // Instance combat-damage watch (CR 603.7b / 510.2, issue #2142) — fires
    // once per combat DAMAGE_DEALT event whose source is the WATCHED
    // permanent ("Whenever that creature deals combat damage this turn",
    // Vigorous Charge). Instance-scoped (requires `watch`, rejects
    // `targetPlayer`) and REPEATING — its body reads the live `$event`
    // (`$event.amount`, checked below) — purged at CLEANUP.
    "this-turn-watched-creature-deals-combat-damage",
    // Instance attack watch (CR 508.3a / 603.7b, issue #7202) — fires when the
    // WATCHED permanent is declared attacking the player who is the monarch
    // ("Whenever that creature attacks the monarch this turn", Okoye, Mighty
    // and Adored). Instance-scoped (requires `watch`, rejects `targetPlayer`),
    // REPEATING across combats, purged at CLEANUP. Its body reads the creature
    // through a `capture`; `$event` stays illegal.
    "this-turn-watched-creature-attacks-monarch",
    // Repeating attack watch over the controller's own declarations (CR 508.3a
    // / 603.7b) — "Whenever you attack this turn, …" (Dalkovan Encampment).
    // Rejects `targetPlayer` and `watch`, purged at CLEANUP.
    "this-turn-you-attack",
    // Repeating watch on any Trigger Head (CR 603.7b) — "Whenever <event> this
    // turn, …". Requires `head`, rejects `targetPlayer` and `watch`, accepts
    // `targetRequirement`; its body reads the live `$event` of the head's own
    // events. Purged at CLEANUP.
    "this-turn-whenever",
    // One-shot cast watch (CR 603.7b) — "when you next cast an instant or
    // sorcery spell this turn". Rejects `targetPlayer` and `watch`; its body
    // reads the live `$event` (the cast).
    "this-turn-next-instant-sorcery-cast",
    // Repeating cast watch with a stated duration (CR 603.7b) — "Until the end
    // of your next turn, whenever you cast a spell". Rejects `targetPlayer` and
    // `watch`; its body reads the live `$event` (the cast), and it is the one
    // timing that accepts `targetRequirement`.
    "until-end-of-your-next-turn-spell-cast",
]);

/** CR 603.7b — `preventDamage`'s `whenPrevented`: the oracle text and body of
 *  the delayed trigger, plus an optional non-empty OR-set of source colours.
 *  The body's own Ops are checked by the nested-script passes, like a
 *  `delayedTrigger`'s. */
function isWhenPreventedTrigger(value: unknown): boolean {
    if (value === null || typeof value !== "object") return false;
    const v = value as Record<string, unknown>;
    const keyList = Object.keys(v);
    for (let i = 0; i < keyList.length; i++) {
        const key = keyList[i];
        if (key !== "oracleText" && key !== "effects" && key !== "sourceColors")
            return false;
    }
    if (!isNonEmptyString(v.oracleText)) return false;
    if (!isOpList(v.effects) || (v.effects as unknown[]).length === 0)
        return false;
    if (v.sourceColors === undefined) return true;
    return (
        Array.isArray(v.sourceColors) &&
        v.sourceColors.length > 0 &&
        v.sourceColors.every(
            (c) => c === "W" || c === "U" || c === "B" || c === "R" || c === "G"
        )
    );
}

/** CR 615.5 — `preventDamage`'s `then`: the closed rider shape, exactly
 *  `{ dealPreventedAmountTo: "source-controller" }`. */
function isPreventionRiderSpec(value: unknown): boolean {
    if (value === null || typeof value !== "object") return false;
    const v = value as Record<string, unknown>;
    const keyList = Object.keys(v);
    if (keyList.length !== 1) return false;
    return v.dealPreventedAmountTo === "source-controller";
}

function isDelayedTiming(value: unknown): boolean {
    return typeof value === "string" && DELAYED_TIMINGS.has(value);
}

/** SHAPE of a `delayedTrigger` Op's `capture` map (ADR 0048): binding-name
 *  keys (the reserved `$each` / `$source` names are rejected), each value a
 *  literal string, an announced target slot, a bare binding ref, a
 *  `$x.controller` property ref, or a `{ select }` LIST-valued source (ADR
 *  0049, issue #866). Binding existence / family / property legality are checked
 *  by the ordered ref pass. */
function isCaptureMap(value: unknown): boolean {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    return Object.entries(value).every(
        ([k, v]) =>
            isBindingName(k) &&
            k !== "$each" &&
            k !== "$source" &&
            k !== "$host" &&
            k !== "$costTapped" &&
            (isNonEmptyString(v) ||
                isTargetRef(v) ||
                isBareRef(v) ||
                isRefValue(v) ||
                isListCaptureSource(v))
    );
}

/** CR 611.2c (issue #3379) — SHAPE of a `grantAbility` Op's `capture` map:
 *  `isCaptureMap`'s scalar sources only. A `{ select }` list capture is a
 *  delayed-trigger shape with no granted-ability reader. */
function isGrantCaptureMap(value: unknown): boolean {
    if (!isCaptureMap(value)) return false;
    return Object.values(value as Record<string, unknown>).every(
        (v) => !isListCaptureSource(v)
    );
}

/** SHAPE of a `reflexiveTrigger` Op's `capture` map (CR 603.12). Same
 *  vocabulary as `isCaptureMap` MINUS the `{ select }` list source, which is a
 *  delayed-only shape (its freeze-at-cast combat-partner semantics has no
 *  reflexive analogue), and minus `$event.<field>` refs (a reflexive ability
 *  triggers off the resolving effect's own action, not a firing event — there
 *  is no `$event` in scope). A bare binding ref is the common case: it carries
 *  the recorded binding VERBATIM so CR 608.2h last-known information survives
 *  onto the separate stack object. */
function isReflexiveCaptureMap(value: unknown): boolean {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    return Object.entries(value).every(
        ([k, v]) =>
            isBindingName(k) &&
            k !== "$each" &&
            k !== "$source" &&
            k !== "$host" &&
            k !== "$costTapped" &&
            (isNonEmptyString(v) ||
                isTargetRef(v) ||
                isBareRef(v) ||
                (isRefValue(v) && !isEventRefValue(v)) ||
                isValueCaptureSource(v))
    );
}

/** SHAPE of a `{ value: <EffectValue> }` capture (CR 608.2h). */
function isValueCaptureSource(value: unknown): boolean {
    return (
        typeof value === "object" &&
        value !== null &&
        Object.keys(value).join() === "value" &&
        isEffectValue((value as { value: unknown }).value)
    );
}

/** SHAPE of a `TargetRequirement` carried inline on an Op (CR 603.3d — the
 *  `reflexiveTrigger` and `delayedTrigger` Ops' own announced targets).
 *  Structural only: a plain
 *  object with a `type` (a non-empty string or array of strings) and a
 *  `count` (a non-negative int, `"X"`, or a `{ min, max? }` range). The FIELD
 *  vocabulary itself is enforced by `tsc` against `TargetRequirement` at
 *  authoring time and by the target-filter registry at resolution time; what
 *  this adds — and what tsc cannot — is that the requirement survives the DB
 *  round-trip as pure JSON (ADR 0046), checked by the script-wide purity
 *  pass.
 *
 *  A bare `count: "X"` is accepted (it's the pre-existing, always-inert
 *  shape below), but `count: { min, max: "X" }` — the CR 601.2c "up to X"
 *  object form the `TargetRequirement.count` type widened to accept for the
 *  SPELL/activated-ability announcement path (issue #2365) — is DELIBERATELY
 *  rejected here, not merely an artifact of the integer-only checks below.
 *  This inline requirement only ever reaches the trigger path
 *  (`raiseTriggerTargetSelection` → `triggerTargetMinMax`, gre/rules.ts),
 *  which has no CR 601.2b X-announcement step (CR 603.3d incorporates
 *  601.2c–d, not 601.2b) and so collapses ANY `max: "X"` straight to `min`,
 *  discarding the announced upper bound entirely. A `{min, max: "X"}`
 *  `reflexiveTrigger` requirement would tsc-check and pass a naive schema
 *  check, then silently choose zero variable targets at runtime with no
 *  signal anything is wrong — exactly the partial-mechanic-ships-silently
 *  shape `.claude/rules/gre-development.md` blocks on (#957/#958). A
 *  genuinely variable "up to X" reflexive-trigger count isn't expressible
 *  today; open an issue if a card needs one instead of authoring this shape.
 *  (Mirrored at `triggerTargetMinMax`'s doc comment, gre/rules.ts — that
 *  function is also reached via a card-def/emblem `TriggeredAbility.
 *  targetRequirement`, a surface this validator does NOT cover, since
 *  `validateAbilityEffectScript` only walks `effects[]`; the catalogue-wide
 *  guard in `cards/__tests__/triggerVariableTargetCount.test.ts` covers
 *  that surface instead.) */
function isInlineTargetRequirement(value: unknown): boolean {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    const req = value as Record<string, unknown>;
    const typeOk =
        isNonEmptyString(req.type) ||
        (Array.isArray(req.type) &&
            req.type.length > 0 &&
            req.type.every(isNonEmptyString));
    if (!typeOk) return false;
    const count = req.count;
    if (count === "X") return true;
    if (typeof count === "number") {
        return Number.isInteger(count) && count >= 0;
    }
    if (typeof count === "object" && count !== null && !Array.isArray(count)) {
        const c = count as Record<string, unknown>;
        const minOk = Number.isInteger(c.min) && (c.min as number) >= 0;
        // `max: "X"` is REJECTED on purpose here — see the function doc
        // comment above. Only `undefined` (unbounded "up to") or a concrete
        // non-negative integer are legal.
        const maxOk =
            c.max === undefined ||
            (Number.isInteger(c.max) && (c.max as number) >= 0);
        return minOk && maxOk;
    }
    return false;
}

/** Per-Op field schemas. Adding an Op = one registry row (mechanicsRegistry),
 *  one executor (interpreter) and one schema row here; the coverage guard
 *  test fails CI when the three drift apart. `bind` (ADR 0045) is an optional
 *  field on the object-moving Ops that can snapshot their target. */
/** CR 717.2a / 717.2d (issue #3234) — a class level a `setLevel` Op may name:
 *  an integer of at least 2. Level 1 is the default every permanent already has
 *  (CR 717.2d), so it is never SET. */
const isClassLevel = (value: unknown): boolean =>
    typeof value === "number" && Number.isInteger(value) && value >= 2;

// Issue #4451 — the field KINDS, tagged on the predicates the rows below use
// (see `AmountCheck` and siblings). A binding declaration's family is per row
// (`bindingDeclaration(kind)`); these are the per-PREDICATE kinds.
isEffectValue.fieldKind = "amount" as const;
isNominationBound.fieldKind = "amount" as const;
isChoiceCount.fieldKind = "amount" as const;
isSignedEffectValue.fieldKind = "amount" as const;
// The signed grammar's one wrapper around an amount (`EffectNegatedValue`).
isSignedEffectValue.innerAmounts = ["negate"] as const;
isLifeLossAmount.fieldKind = "amount" as const;
isLifeLossAmount.innerAmounts = ["negate"] as const;
isMayPayCostOrDynamic.fieldKind = "amountHost" as const;
// The three dynamic cost shapes' amounts (`DynamicMayPay*Cost`).
isMayPayCostOrDynamic.innerAmounts = [
    "reducedBy",
    "energyEqualTo",
    "genericEqualTo",
] as const;
isPredicate.fieldKind = "amountHost" as const;
// A comparison predicate's two operands (`EffectComparisonPredicate`).
isPredicate.innerAmounts = ["left", "right"] as const;
isLibraryPosition.fieldKind = "amount" as const;
isBaseStatValue.fieldKind = "amount" as const;
isEffectTokenSpec.fieldKind = "scriptScope" as const;

const OP_SCHEMAS: OpSchemaTable = {
    // CR 615.12 — `unpreventable` skips every CR 615 prevention
    // step, protection's damage leg included (CR 702.16e words itself "is
    // prevented"). Omitted/false is the default preventable path
    // every other `dealDamage` card uses.
    // CR 614.9 — `unredirectable` skips REDIRECTION replacements
    // only ("…or dealt instead to another permanent or player", Lava Burst).
    // Independent of `unpreventable`, NOT implied by it: kicked Urza's Rage is
    // unpreventable and still redirectable, so the two are validated (and
    // authored) separately.
    // CR 120.1 — optional `source` names a bound PERMANENT that
    // is the damage source instead of the resolving stack item (Backlash: the
    // tapped creature deals the damage). An object selector (a `$c`-style bind
    // ref); routed through the permanent-source player-damage pipeline.
    dealDamage: {
        required: { amount: isEffectValue, to: isDamageRecipient },
        optional: {
            unpreventable: isBoolean,
            unredirectable: isBoolean,
            source: isObjectSelector,
            // CR 608.2h — snapshot of the recipient, taken before the damage.
            bind: bindingDeclaration("snapshot"),
            // CR 120.3 — the player actually dealt the damage (post-
            // prevention, post-redirection); uncaptured when none was.
            bindDamagedPlayer: bindingDeclaration("player"),
            // CR 120.4a — damage beyond lethal goes to the permanent's
            // controller instead.
            excessToController: isBoolean,
        },
        check: (entry) =>
            entry.excessToController !== undefined &&
            typeof entry.to === "object" &&
            entry.to !== null &&
            !("target" in entry.to || "ref" in entry.to)
                ? ["`excessToController` needs an object recipient"]
                : [],
    },
    // CR 120.3 — simultaneous no-target mass damage. At least one half
    // (`creatures` / `players`) must name a recipient set, else the Op is inert.
    dealDamageToEach: {
        required: { amount: isEffectValue },
        optional: {
            creatures: isEachDamageCreatures,
            players: isEachDamagePlayers,
        },
        check: (entry) =>
            entry.creatures === undefined && entry.players === undefined
                ? ["needs `creatures` and/or `players`"]
                : [],
    },
    // CR 601.2d / 120.4 — divide-as-you-choose damage over the announced target
    // group (Arc Lightning, Fiery Justice, Meteor Shower). `total` mirrors the
    // card's `divideAsChosen.total`.
    dealDamageDividedAsChosen: { required: { total: isDamageDivideTotal } },
    // CR 601.2d / 122.1 — the counters twin: `total` mirrors the card's
    // `divideAsChosen.total`; `bind` is a PICKS list, one entry per counter
    // put on a creature this way.
    distributeCountersAsChosen: {
        required: { counter: isNonEmptyString, total: isDivideTotal },
        optional: { bind: bindingDeclaration("picks") },
    },
    draw: { required: { player: isPlayerRef, count: isEffectValue } },
    discardAtRandom: {
        required: { player: isPlayerRef, count: isEffectValue },
        optional: { bind: bindingDeclaration("snapshot") },
    },
    // issue #1947 — no fields: always picks from the pile linked to
    // $source and routes to that card's own owner's hand.
    randomExileToHand: { required: {} },
    // Issue #1702 — a random pick over `choice`'s pool vocabulary,
    // binding PICKS and moving nothing. `top` windows a library only: in any
    // other zone there is no "top" to window.
    selectAtRandom: {
        required: {
            zone: (v) =>
                v === "hand" ||
                v === "graveyard" ||
                v === "library" ||
                v === "exile",
            count: isEffectValue,
            bind: bindingDeclaration("picks"),
        },
        optional: {
            zoneOwnerId: isPlayerRef,
            filter: (v) => isCardFilter(v),
            top: isEffectValue,
        },
        check: (entry) =>
            entry.top !== undefined && entry.zone !== "library"
                ? ['"top" is valid only with zone: "library"']
                : [],
    },
    gainLife: { required: { player: isPlayerRef, amount: isEffectValue } },
    addPlayerCounter: {
        required: {
            player: isPlayerRef,
            counter: isPlayerCounterKind,
            amount: isEffectValue,
        },
    },
    // CR 701.34a (issue #10532) — PROLIFERATE: the chooser picks any number of
    // permanents and/or players with a counter, each gets one more counter of
    // every kind it has. The candidate set and the "+1 of each kind" are the
    // rule's own, so the only field is WHO proliferates. No `bind`: no shipped
    // script reads the proliferated objects back.
    proliferate: {
        required: { player: isPlayerRef },
        optional: { prompt: isNonEmptyString },
    },
    loseLife: {
        required: { player: isPlayerRef, amount: isLifeLossAmount },
        optional: {
            // CR 119.3 — NUMBER binding: the life actually lost ("the total
            // life lost this way", CR 702.101a).
            bindLost: bindingDeclaration("number"),
        },
    },
    // CR 500.7 (issue #686) — schedule an extra turn for `player` (Time Warp).
    extraTurn: {
        required: { player: isPlayerRef },
        optional: { after: (v) => v === "their-next-turn" },
    },
    controlNextTurn: { required: { player: isPlayerRef } },
    // CR 500.8 (issue #2886) — add one additional combat phase to the turn in
    // progress (Fear of Missing Out). NO fields: the phase belongs to the turn
    // (no player to name) and the queue entry is unanchored (no `after` —
    // ADR 0111 decision 2), so any field at all is a rejection.
    extraCombat: { required: {} },
    // CR 614.10 (issue #1957) — `player` skips their next turn (Waterspout
    // Elemental).
    skipNextTurn: { required: { player: isPlayerRef } },
    // CR 601.3a (issue #1057) — a turn-scoped per-player cast lock (Xantid
    // Swarm). `player` names whom to lock (the defending player via "opponent").
    // `cardTypes` (issue #1124, Abeyance) optionally narrows the lock to those
    // card types; omitted forbids every spell.
    restrictCasting: {
        required: { player: isPlayerRef },
        optional: {
            cardTypes: (v: unknown) => isStringArray(v, TOKEN_CARD_TYPES),
            // Negative filter: "noncreature spells" = ["Creature"].
            excludeCardTypes: (v: unknown) =>
                isStringArray(v, TOKEN_CARD_TYPES),
            fromOutsideHand: (v: unknown) => v === true,
            duration: (v: unknown) => v === "until-next-turn",
        },
        check: (entry) => {
            const errors: string[] = [];
            if (entry.duration !== undefined && !entry.fromOutsideHand) {
                errors.push('"duration" is valid only with fromOutsideHand');
            }
            if (
                entry.fromOutsideHand &&
                (entry.cardTypes ?? entry.excludeCardTypes) !== undefined
            ) {
                errors.push("fromOutsideHand takes no card-type filter");
            }
            return errors;
        },
    },
    // CR 602.1 / 605.1a (issue #1124) — a turn-scoped per-player "can't
    // activate non-mana abilities" lock (Abeyance). `player` names whom to lock.
    restrictActivation: { required: { player: isPlayerRef } },
    // CR 305.1 / 101.2 (issue #2145) — a turn-scoped per-player "can't play
    // lands" lock (Turf Wound). `player` names whom to lock.
    restrictLandPlay: { required: { player: isPlayerRef } },
    // CR 119.7 / 611.2a — a game-long "can't gain life" lock on a player;
    // `duration: "turn"` (CR 514.2, issue #11229) ends it at CLEANUP. Absent
    // is the game-long form, so no other value is read.
    restrictLifeGain: {
        required: { player: isPlayerRef },
        optional: { duration: (v) => v === "turn" },
    },
    // CR 305.2 (issue #7220) — turn-scoped additional land plays. `count` is
    // a positive integer: zero grants nothing, so it would validate an inert
    // script.
    grantExtraLandDrops: {
        required: {
            player: isPlayerRef,
            count: (v: unknown) =>
                typeof v === "number" && Number.isInteger(v) && v >= 1,
        },
    },
    // CR 400.11b (issue #9473) — turn-scoped plays from outside the game.
    // `count` is a positive integer: zero grants nothing, so it would
    // validate an inert script.
    grantOutsideGamePlays: {
        required: {
            player: isPlayerRef,
            count: (v: unknown) =>
                typeof v === "number" && Number.isInteger(v) && v >= 1,
        },
    },
    // CR 504.1 (issue #1097 — Elfhame Sanctuary) — a one-shot per-player
    // "skip your draw step this turn" flag. `player` names whose draw step
    // to skip.
    skipDrawStepThisTurn: { required: { player: isPlayerRef } },
    // CR 601.3b (Teferi, Time Raveler +1) — grant a per-player "cast as though
    // it had flash" timing permission. `player` names the grantee; `cardTypes`
    // (optional) narrows the grant to those card types (Teferi: ["Sorcery"]);
    // omitted grants flash for every spell.
    grantCastTiming: {
        required: { player: isPlayerRef },
        optional: {
            cardTypes: (v: unknown) => isStringArray(v, TOKEN_CARD_TYPES),
        },
    },
    // CR 609.4b / 118.14 (issue #2890, North Star) — grant a one-shot
    // "for one spell this turn, you may spend mana as though it were mana of
    // any type/color" permission. `player` names the grantee; `breadth` is
    // REQUIRED (there is no defensible default — the two wordings differ on
    // whether a `{C}` pip is payable with coloured mana, CR 107.4c).
    grantSpellManaSubstitution: {
        required: {
            player: isPlayerRef,
            breadth: (v: unknown) => v === "any-color" || v === "any-type",
        },
    },
    // CR 609.4b / 514.2 (issue #3811, False Dawn) — an until-end-of-turn,
    // every-cost permission to spend `from` mana as though it were mana of any
    // type/color. `from` is one of the six mana types (CR 106.1b); `breadth`
    // is REQUIRED for the same reason as the one-shot sibling above.
    grantManaSubstitution: {
        required: {
            player: isPlayerRef,
            from: (v: unknown) =>
                typeof v === "string" &&
                ["W", "U", "B", "R", "G", "C"].includes(v),
            breadth: (v: unknown) => v === "any-color" || v === "any-type",
        },
    },
    // CR 614.1a / 514.2 (issue #3811, False Dawn) — the until-end-of-turn
    // production-colour replacement. `color` is one of the FIVE colours (CR
    // 105.1): the effect turns coloured mana into coloured mana, and
    // "colorless" is not a colour a printed replacement of this shape names.
    replaceManaProductionColor: {
        required: {
            player: isPlayerRef,
            color: (v: unknown) =>
                typeof v === "string" && ["W", "U", "B", "R", "G"].includes(v),
        },
    },
    // CR 601.2f / 514.2 (issue #3340, Urza, Planeswalker's +2) — install a
    // FLOATING turn-scoped cost reduction on the spells `player` casts this
    // turn. `amount` is REQUIRED and must carry at least one positive pip: a
    // `{}` reduction is a no-op that would validate cleanly and then do
    // nothing at runtime, the same "empty object is truthy" hazard
    // `hasManaCostPip` guards for `manaChoices`. `filter` (optional) narrows
    // it to the matching spells (Urza: types artifact/instant/sorcery);
    // omitted reduces every spell that player casts.
    reduceSpellCostThisTurn: {
        required: {
            player: isPlayerRef,
            amount: isFixedGenericReduction,
        },
        optional: {
            filter: isSpellFilter,
            // CR 611.2a (issue #9435) — a closed literal set, so a typo can
            // never validate into the "this turn" default.
            duration: (v: unknown) =>
                v === "this-turn" || v === "until-your-next-turn",
        },
    },
    // CR 305.1-analog / 601 (issue #1149) — grant a turn-scoped, player-wide
    // graveyard play/cast permission (Yawgmoth's Will). `player` names the
    // grantee; `actions` (optional, defaults to both) narrows to "play-land"
    // and/or "cast"; `maxManaValue` (optional) caps the cast half.
    grantGraveyardPlay: {
        required: { player: isPlayerRef },
        optional: {
            actions: (v: unknown) => isStringArray(v, GRAVEYARD_PLAY_ACTIONS),
            maxManaValue: (v: unknown) =>
                typeof v === "number" && Number.isInteger(v) && v >= 0,
            cardTypes: (v: unknown) =>
                isStringArray(v, new Set<string>(CARD_TYPES)),
            additionalCost: (v: unknown) => v === "forage",
            entersWithCounter: (v: unknown) => v === "finality",
        },
    },
    // CR 614 (issue #1145 / #1149) — arm a turn-scoped graveyard-bound
    // exile-redirect grant (Yawgmoth's Will's second clause). `player` names
    // the grantee.
    armGraveyardRedirect: { required: { player: isPlayerRef } },
    // CR 601.3 / 118.9 (issue #1156) — grant cast/play permission (+
    // optional cost waiver) for the exile card a preceding `choice(zone:
    // "exile")` Op picked. `card` is a bare picks ref; `player` names the
    // grantee; `window`/`withoutPayingManaCost` are optional.
    grantCastFromExile: {
        required: {
            // A bare picks ref (a preceding `choice(zone: "exile")` pick), OR
            // the CR 607 linked-exile selector `{ exiledWithSource: true }`
            // (issue #783 — Hideaway's "you may play the exiled card": the card
            // THIS ability's own source exiled, which no binding can name
            // because the two abilities resolve separately).
            card: (v: unknown) =>
                isExiledWithSourceSelector(v) || isBarePicksRef(v),
            player: isPlayerRef,
        },
        optional: {
            // CR 514.2 / 608.2g — a closed literal set. The primitive accepts
            // a further window ("until-your-next-upkeep") that no DSL card has
            // needed yet; the Op's surface stays the subset its cards actually
            // name, so a typo can never validate.
            window: (v: unknown) =>
                v === "this-turn" ||
                v === "while-exiled" ||
                v === "until-end-of-your-next-turn" ||
                v === "during-your-next-turn" ||
                v === "until-next-end-step",
            withoutPayingManaCost: isBoolean,
            // CR 611.2b (issue #7295) — "you may play them if you control a
            // Wizard": the permission is live only while a board predicate
            // holds. Only the `control` shape (a `PermanentFilter` on the
            // grantee's battlefield) is admitted; the stamped
            // `AlternativeCostCondition` has more kinds, none of which a
            // standing permission has a card for.
            condition: isControlCondition,
            // CR 609.4b (issue #7228) — "mana of any type can be spent to cast
            // that spell": the SpellContext opt's closed breadth literal.
            manaSubstitution: (v: unknown) =>
                v === "any-color" || v === "any-type",
            // CR 305.9 (issue #1689) — true iff the grant's Oracle text says
            // "play" (land-inclusive), never for a "cast"-only grant.
            includesLand: isBoolean,
            // CR 601.2f (issue #2383) — an object-scoped cost increase riding
            // this one grant ("A spell cast this way costs {2} more to cast"
            // — Elite Spellbinder). A real pip-bearing cost: `{}` would tax
            // nothing, and `X` is meaningless in an increase (the caster
            // announces X, an increase can't reopen it).
            costIncrease: (v: unknown) =>
                isManaCost(v) &&
                hasManaCostPip(v) &&
                // CR 107.3 — a VARIABLE X (`{ X: "X" }`) is meaningless in an
                // increase: X is locked in at announcement (CR 601.2b) and a
                // cost increase applies afterwards, with nothing to read it
                // from. A NUMERIC `X` is this engine's generic-mana key
                // (`{ X: 2 }` is {2}, Elite Spellbinder's own tax) and is the
                // expected shape.
                (v as { X?: unknown }).X !== "X",
        },
        check: (entry) => {
            // CR 601.2f / 118.9d — a SCOPE decision, not a rules impossibility:
            // an increase applies to the mana component even when that
            // component is {0}, so "cast it without paying its mana cost, and
            // it costs {2} more" would legally cost {2}. No shipped card wants
            // that pair, the SpellContext primitive carries no such guard, and
            // `getLegalActions`'s `isFreeExileCast` branch judges affordability
            // against a hard-coded `{}` with no cost modifiers folded — so a
            // card that set both would be OFFERED a free cast and then park
            // unpayable at announce. Rejected here until a card needs it and
            // that branch learns to fold.
            if (
                entry.withoutPayingManaCost === true &&
                "costIncrease" in entry
            ) {
                return [
                    '"costIncrease" is meaningless with "withoutPayingManaCost" (no cost to increase)',
                ];
            }
            return [];
        },
    },
    // CR 601.3 / 118.9 (issue #1344) — grant cast permission (+
    // optional cost waiver) for a graveyard card. `card` is EITHER a bare
    // picks ref (the card a preceding Op bound — Malcolm), the `$each` member of
    // a `forEach` over a graveyard (Case of the Uneaten Feast) OR an announced
    // target slot (`{ target: n }`, CR 601.2c — Emry, Lurker of the Loch,
    // issue #1650); an `$event` ref is deliberately NOT accepted (there is no
    // graveyard-card event family). `player` names the grantee;
    // `window`/`withoutPayingManaCost` are optional.
    grantCastFromGraveyard: {
        required: {
            card: (v: unknown) => isTargetRef(v) || isBarePicksRef(v),
            player: isPlayerRef,
        },
        optional: {
            window: (v: unknown) =>
                v === "this-turn" || v === "while-in-graveyard",
            withoutPayingManaCost: isBoolean,
            // issue #2380 — "If that spell would be put into your graveyard,
            // exile it instead" (Jace, Telepath Unbound's −3).
            exilesOnResolve: isBoolean,
            // CR 305.1 — "you may PLAY that card": a land is playable too.
            includesLand: isBoolean,
        },
    },
    // CR 702.34a (issue #4756) — grant flashback until end of turn to an
    // announced graveyard-card target, cost = its own mana cost. `card` is a
    // target slot or a `forEach` member's bare ref (the mass form): no picks
    // ref and no explicit cost until a card prints one (the Op's doc in
    // `convex/cards/types.ts`).
    grantFlashback: {
        required: {
            card: (v: unknown) => isTargetRef(v) || isBareRef(v),
        },
    },
    // CR 608.2g (issue #1477 / #1478 / #1961) — play a card as part of this
    // resolution (a "you may cast/play" with no duration). `player` names the
    // caster; `free` (optional) waives the mana cost (Malcolm); `includesLand`
    // (optional, CR 116.2a/305) opts the LAND branch in — set it only when the
    // Oracle text says "play" (Hideaway); `resultBind` (optional) names a
    // boolean outcome binding a downstream `if` reads (Chandra).
    // Two mutually-exclusive card SOURCES:
    //   - `card` + `source` ("graveyard"/"exile") — either a bare picks ref
    //     (Malcolm) or the CR 607 linked-exile selector
    //     `{ exiledWithSource: true }` (issue #1961 — Hideaway's "you may play
    //     the exiled card", which no binding can name because the exiling and
    //     the playing ability resolve separately); the linked selector requires
    //     `source: "exile"`.
    //   - `fromTopOfLibrary: true` — exile + offer the top of the caster's
    //     library (cast from exile), Chandra's +1. `card`/`source` omitted.
    castDuringResolution: {
        required: {
            player: isPlayerRef,
        },
        optional: {
            card: (v: unknown) =>
                isExiledWithSourceSelector(v) ||
                isThisCardSelector(v) ||
                isTargetedCardsSelector(v) ||
                isBarePicksRef(v) ||
                isTargetRef(v),
            source: (v: unknown) =>
                v === "graveyard" || v === "exile" || v === "hand",
            fromTopOfLibrary: (v: unknown) => v === true,
            free: isBoolean,
            // CR 118.9 — "by paying [cost] rather than its mana cost"
            // (Miracle, CR 702.94a).
            alternativeCost: isManaCost,
            // CR 118.9 — "by discarding a card rather than paying its mana
            // cost".
            alternativeDiscard: (v: unknown) =>
                typeof v === "number" && Number.isInteger(v) && v > 0,
            // CR 116.2a / 305.9 (issue #1961) — true iff the granting Oracle
            // text says "play" (land-inclusive), never for a "cast"-only grant.
            includesLand: isBoolean,
            resultBind: bindingDeclaration("boolean"),
            // Issue #2608 — "cast any number of spells from among <set>".
            anyNumber: (v: unknown) => v === true,
            // CR 707.12 — "cast a copy of" the bound card.
            asCopy: (v: unknown) => v === true,
            // CR 202.3 — "total mana value N or less" across an any-number loop.
            totalManaValueAtMost: (v: unknown) =>
                typeof v === "number" && Number.isInteger(v) && v >= 0,
            // CR 614.1a — "If that spell would be put into your graveyard,
            // exile it instead" (Bilbo, Thief in the Night).
            exilesOnResolve: isBoolean,
            // CR 709.3a / 712.8c / 716.3a — the spell types the permission
            // names, asked of each face; and the rider's own type scope.
            spellTypes: isCardTypeList,
            // CR 406.3b — "if that spell's mana value is N or less": a
            // quality of the resulting spell, asked of each face.
            manaValueAtMost: (v: unknown) =>
                typeof v === "number" && Number.isInteger(v) && v >= 0,
            exilesOnResolveForTypes: isCardTypeList,
            // CR 702.62a — Suspend's "it gains haste until you lose control of
            // the spell or the permanent it becomes" rider.
            hasteUntilControlLost: (v: unknown) => v === true,
        },
        check: (entry) => {
            const errors: string[] = [];
            const hasCard = "card" in entry;
            if (
                "exilesOnResolveForTypes" in entry &&
                entry.exilesOnResolve !== true
            ) {
                errors.push(
                    'field "exilesOnResolveForTypes" requires "exilesOnResolve"'
                );
            }
            if (
                "spellTypes" in entry &&
                (entry.anyNumber === true ||
                    entry.includesLand === true ||
                    "alternativeCost" in entry)
            ) {
                errors.push(
                    'field "spellTypes" is not valid with "anyNumber", "includesLand" or "alternativeCost"'
                );
            }
            const fromTop = entry.fromTopOfLibrary === true;
            // CR 115.1 + CR 608.2b — an announced slot names a card in a
            // graveyard ("target … card from your graveyard"); one card, so
            // neither the any-number loop nor a copy of it is read.
            if (
                isTargetRef(entry.card) &&
                (entry.source !== "graveyard" ||
                    entry.anyNumber === true ||
                    entry.asCopy === true)
            ) {
                errors.push(
                    'a target "card" requires source "graveyard", without "anyNumber" or "asCopy"'
                );
            }
            if (
                entry.asCopy === true &&
                // The copied card is a bound picks ref, or the ability's own
                // source card (`{ thisCard: true }`, a card granted an ability
                // in exile: "Create a copy of this card").
                ((!isBarePicksRef(entry.card) &&
                    !isThisCardSelector(entry.card) &&
                    !isTargetedCardsSelector(entry.card)) ||
                    entry.source !== "exile" ||
                    (entry.anyNumber === true &&
                        !isBarePicksRef(entry.card) &&
                        !isTargetedCardsSelector(entry.card)) ||
                    entry.includesLand === true)
            ) {
                errors.push(
                    'field "asCopy" requires a bare picks "card" (or { thisCard: true }) and source "exile", without "includesLand"'
                );
            }
            if ("totalManaValueAtMost" in entry && entry.anyNumber !== true) {
                errors.push(
                    'field "totalManaValueAtMost" requires "anyNumber"'
                );
            }
            // CR 608.2g — "any number" iterates a SET of cards an earlier Op
            // bound; the single-card shapes name exactly one card (the top of
            // the library, the one CR 607 linked card), a land PLAY is a
            // special action the loop does not offer, and there is no single
            // cast/not-cast outcome to bind.
            if (
                isTargetedCardsSelector(entry.card) &&
                (entry.anyNumber !== true || entry.source !== "exile")
            ) {
                errors.push(
                    '{ targetedCards: true } requires "anyNumber" and source "exile"'
                );
            }
            if (entry.anyNumber === true) {
                if (
                    !hasCard ||
                    (!isBarePicksRef(entry.card) &&
                        !isTargetedCardsSelector(entry.card))
                ) {
                    errors.push(
                        'field "anyNumber" requires "card" to be a bare picks ref or { targetedCards: true } naming the set of cards'
                    );
                }
                const fieldList = [
                    "includesLand",
                    "resultBind",
                    "alternativeCost",
                    "exilesOnResolve",
                    "exilesOnResolveForTypes",
                    "hasteUntilControlLost",
                ] as const;
                for (let i = 0; i < fieldList.length; i++) {
                    const field = fieldList[i];
                    if (field in entry) {
                        errors.push(
                            `field "${field}" is not valid with "anyNumber"`
                        );
                    }
                }
            }
            if (
                "alternativeDiscard" in entry &&
                (entry.free === true ||
                    "alternativeCost" in entry ||
                    entry.anyNumber === true ||
                    entry.includesLand === true)
            ) {
                // CR 118.9a — one alternative cost per spell.
                errors.push(
                    'field "alternativeDiscard" is not valid with "free: true", "alternativeCost", "anyNumber" or "includesLand"'
                );
            }
            if (entry.free === true && "alternativeCost" in entry) {
                // CR 118.9 — one cost replaces the mana cost: either nothing
                // ("without paying") or the alternative one, never both.
                errors.push(
                    'field "alternativeCost" is not valid with "free: true"'
                );
            }
            if (fromTop) {
                if (hasCard) {
                    errors.push(
                        'field "card" is not valid with "fromTopOfLibrary" (the top-of-library card is the source)'
                    );
                }
                if ("source" in entry) {
                    errors.push(
                        'field "source" is not valid with "fromTopOfLibrary" (it is always cast from exile)'
                    );
                }
            } else {
                if (!hasCard) {
                    errors.push(
                        'requires "card" (a bare picks ref, a target slot, { exiledWithSource: true } or { thisCard: true }) unless "fromTopOfLibrary: true" is set'
                    );
                }
                if (!("source" in entry)) {
                    errors.push('field "source" is required with "card"');
                } else if (
                    isExiledWithSourceSelector(entry.card) &&
                    entry.source !== "exile"
                ) {
                    // CR 607 / 406 — the linked selector names a card the source
                    // permanent EXILED, so it can only be played from exile.
                    errors.push(
                        'field "source" must be "exile" with { exiledWithSource: true }'
                    );
                } else if (entry.source === "hand" && entry.includesLand) {
                    // CR 305.1 — a land is played from hand by the ordinary
                    // special action; no grant here plays one.
                    errors.push(
                        'field "includesLand" is not valid with source "hand"'
                    );
                }
            }
            return errors;
        },
    },
    // CR 702.85a (issue #3216) — the CASCADE keyword's whole triggered ability.
    // `player` is the cascading spell's controller and is the ONLY field: the
    // walk's threshold is read live off the spell on the stack (never authored),
    // the cast is always free and always from exile, and the tail is always the
    // library bottom in a random order. Emitted only by `expandCascade`, so a
    // hand-written occurrence in a card file is a bug the reviewer catches, not
    // a shape the validator has to admit variations of.
    cascade: {
        required: { player: isPlayerRef },
    },
    // CR 106.1 (issue #850) — add mana to a player's mana pool. `mana` is the
    // JSON-pure per-colour amount map (WUBRGC; positive integer or EffectValue); `player`
    // (optional) names whose pool (default the resolving controller).
    addMana: {
        required: { mana: isManaPool },
        // CR 702.189a (issue #3235) — `persistsUntil` is orthogonal to both
        // siblings: it neither changes what is produced nor whose pool gets
        // it, so no combination is rejected. Absent is the CR 500.5 default.
        optional: { player: isPlayerRef, persistsUntil: isManaPersistence },
    },
    // CR 106.4 (issue #5260) — empty a player's mana pool. `player` names
    // whose pool; there is no optional field (the drained record is dropped).
    drainManaPool: {
        required: { player: isPlayerRef },
    },
    // CR 106.1b — one mana of a type the firing tap produced. `player`
    // (optional) names whose pool (default the resolving controller).
    addManaOfProducedType: {
        required: {},
        optional: { player: isPlayerRef },
    },
    destroy: {
        required: { target: isObjectSelector },
        optional: {
            bind: bindingDeclaration("snapshot"),
            bindAll: bindingDeclaration("picks"),
            cantBeRegenerated: isBoolean,
        },
    },
    // `linkToSource` (CR 607.2a) — stamp the exiled card for a linked "cards
    // exiled with it" ability of the same object.
    exile: {
        required: { target: isObjectSelector },
        optional: {
            bind: bindingDeclaration("snapshot"),
            linkToSource: isBoolean,
        },
    },
    // CR 701.65a (issue #3551) — airbend one object, a permanent or a spell.
    airbend: { required: { target: isObjectSelector } },
    // CR 608.2 (issue #1097) — the resolving spell exiles ITSELF instead of
    // going to the graveyard (Recall / Restock). No fields — it always
    // redirects the currently-resolving stack item. Mirrors
    // `shuffleSelfIntoLibrary`'s empty-required shape exactly.
    exileSelf: {
        required: {},
        optional: { encodedOn: isBarePicksRef, withCounters: isCountersMap },
    },
    // CR 603.7a / 701.13 / ADR 0028 — exile the announced target keyed to
    // `$source`, arming the exile-and-return bundle (O-Ring / Banishing Light /
    // Tawnos's Coffin). `returnTapped` returns the host tapped; `includeAttachments`
    // bundles its Auras/Equipment to travel with and return re-attached (default
    // false — host-only). No `sourceId` field: the bundle always keys to the
    // resolving source, set by the interpreter, not the author.
    exileWithAttachments: {
        required: { target: isObjectSelector },
        // `noteCounters` (issue #3590, CR 122.2) — carry the host's counters
        // back; absent means the returning object has none.
        optional: {
            returnTapped: isBoolean,
            includeAttachments: isBoolean,
            noteCounters: isBoolean,
            // CR 610.3b — `false` drops the duration (the printed pair).
            untilLeaves: isBoolean,
            // CR 607.2a — stamp the host for a linked "exiled with" reader.
            linkToSource: isBoolean,
            // CR 608.2h — the exiled object's last-known information.
            bind: bindingDeclaration("snapshot"),
        },
    },
    // CR 603.7a / ADR 0028 — return every exile-and-return bundle held by
    // `$source`. No parameters — the source is always the resolving ability's own.
    returnExiledForSource: { required: {} },
    // CR 608.2h / 400.7 (issue #2384) — persist an in-script snapshot binding
    // onto the resolving SOURCE permanent so a LATER ability of the same source
    // can read it back (Skyclave Apparition's ETB exile → its own leave-
    // trigger). `ref` is a BARE binding name (no property path); the ordered
    // ref pass checks it names a snapshot binding an earlier Op bound, exactly
    // like an object position. No key field — the memory is always keyed by
    // `ctx.sourceInstanceId`, mirroring `exileWithAttachments` (ADR 0028).
    captureBinding: { required: { ref: isBindingName } },
    // CR 608.2h (issue #2384) — the READ half: restore the row this source
    // captured under `bind`, DECLARING `bind` as an ordinary snapshot binding
    // for the rest of the script (the generic `bind` walker below picks it up,
    // so every downstream ref is checked exactly as for a `destroy`/`exile`
    // bind).
    recallCapturedBinding: {
        required: { bind: bindingDeclaration("snapshot") },
    },
    // CR 701.3a/701.3c (ADR 0065, issue #1311) — attach $source to the
    // announced target permanent (Reconfigure's first activated ability).
    attach: {
        required: { target: isObjectSelector },
        // Issue #3248 — the attached object when it is not `$source`.
        optional: { attachment: isObjectSelector },
    },
    // CR 701.3d (ADR 0065, issue #1311) — unattach $source from whatever
    // it's currently attached to (Reconfigure's second activated ability).
    // No target field — legality of "currently attached" is enforced by the
    // ability's own `canActivate` gate, not by this Op.
    unattach: { required: {} },
    // CR 400.7 — a plain zone change. `target` is an object
    // selector (announced slot or a bare snapshot ref like `$source`); `to` is
    // the destination zone. The source zone is inferred from the object's kind,
    // so there is no `from` field. `bind` snapshots the object
    // BEFORE the move — valid alongside `target` always, or alongside `cards`
    // ONLY when `to: "battlefield"` (below).
    // SECOND SHAPE: `cards` (a bare choice-picks ref) +
    // `player` + `from` — the search/self-select half of a tutor/fetch/
    // graveyard-pick effect, consuming a `choice(zone: "library" | "hand" |
    // "graveyard")` Op's picks (a hidden zone has no announced-target form,
    // CR 601.2b; a graveyard pick is a self-selection, not a spell target).
    // `tapped` (optional) is valid only alongside `cards` AND
    // `to: "battlefield"` (Fabled Passage's forced-tapped fetch). `bind`
    // is likewise valid alongside `cards`
    // only with `to: "battlefield"` — it snapshots the permanent that just
    // entered, unblocking a follow-up Op (haste grant, delayed-sacrifice
    // capture) on a hand-sourced permanent (Sneak Attack, Cauldron Dance's
    // hand-side clause).
    // THIRD SHAPE — a bulk WHOLE-ZONE move: `player` + `from`,
    // no `target` and no `cards`. Every card in `from` moves to `to`, no
    // selection (Timetwister / Echo of Eons's "shuffles their hand and
    // graveyard into their library"). Exactly one of `target` / `cards` /
    // whole-zone (neither `target` nor `cards`) applies; `player`/`from` are
    // required with EITHER `cards` or whole-zone, and invalid with `target`.
    moveZone: {
        required: { to: isMoveZone },
        optional: {
            // issue #1967 — `target` accepts the shared object selector OR the
            // FIFTH shape's positional graveyard selector (`{ zone, position,
            // … }`). Widened here and NOWHERE else: see `isMoveZoneTarget`.
            target: isMoveZoneTarget,
            bind: bindingDeclaration("snapshot"),
            controller: isPlayerRef,
            cards: isBarePicksRef,
            player: isPlayerRef,
            // CR 400.1 — `"hand-or-graveyard"` is the `cards` shape's
            // battlefield entry of a two-zone pick, gated in `check`.
            from: (v) => isMovableZone(v) || v === "hand-or-graveyard",
            tapped: isBoolean,
            // issue #2390 — CR 506.3c: the entering permanent joins the current
            // combat as an attacker ("put this card onto the battlefield from
            // your hand tapped and attacking", Ninjutsu CR 702.49a).
            attacking: isBoolean,
            // issue #1104 — the FOURTH shape: a filter-driven bulk sweep
            // across one or more zones (Lobotomy).
            fromZones: isMovableZoneArray,
            filter: isCardFilter,
            // issue #1726 — battlefield → library at a 1-based position from
            // the top (Teferi, Hero of Dominaria's −3 "third from the top");
            // widened by issue #3242 to a value, "bottom" or `{ beneathTop }`.
            position: isLibraryPosition,
            // issue #1947 — stamp `linkExileToSource` on every moved card
            // (the "cards" shape's own search-and-exile sweep), valid only
            // alongside `to: "exile"` (Skyship Weatherlight).
            linkToSource: isBoolean,
            // CR 610.3a / 610.3b — the "cards" shape's "until this leaves the
            // battlefield" declaration, valid only on a linked exile.
            untilSourceLeaves: isBoolean,
            // issue #2993 — the type line the returning permanent ENTERS with
            // ("return it to the battlefield. It's an enchantment."), valid
            // only on the `target` shape with `to: "battlefield"`.
            entersAs: isEntryTypeLine,
            // CR 205.1b / 613.4b — the characteristics the returning
            // permanent enters with on top of its own ("a 1/1 Spirit in
            // addition to its other types"), valid where `entersAs` is and in
            // the simultaneous exile-return batch.
            entersAlsoAs: isEntryAdditions,
            // issue #1372 — counters the entering permanent is given AS it
            // enters ("with a -1/-1 counter on it", Persist, CR 122.6), valid
            // only with `to: "battlefield"` on the `target` shape or on the
            // `cards` shape from a zone other than hand.
            entersWithCounters: isCountersMap,
            // CR 303.4f — the host a returning Aura enters attached to, valid
            // only on the `target` shape with `to: "battlefield"`.
            attachTo: isObjectSelector,
            // issue #4302 — the whole-zone shape's NUMBER binding: how many
            // cards the move took out of `from` ("shuffle the cards from your
            // hand into your library, then draw that many cards").
            bindCount: bindingDeclaration("number"),
            // issue #3812 — the whole-zone shape's CR 406.3 face-down exile
            // ("exiles all cards from their hand face down", Suppress) and
            // its PICKS binding of every card moved ("those cards").
            faceDown: isBoolean,
            bindAll: bindingDeclaration("picks"),
        },
        check: (entry) => {
            const hasTarget = "target" in entry;
            const hasCards = "cards" in entry;
            const hasFromZones = "fromZones" in entry;
            const hasBulk = !hasTarget && !hasCards && !hasFromZones;
            // issue #1323 — the SIXTH shape: `target` is the linked-exile
            // selector rather than an announced slot / bare ref / positional
            // pick. Computed once here so both the `linkToSource` and
            // `filter` relaxations below and the shape's own from/position
            // rejections can share it.
            const isExiledWithSourceTarget =
                hasTarget && isExiledWithSourceSelector(entry.target);
            const errors: string[] = [];
            if (
                (hasTarget && hasCards) ||
                (hasTarget && hasFromZones) ||
                (hasCards && hasFromZones)
            ) {
                errors.push(
                    'at most one of "target" / "cards" / "fromZones" may be present (omit all three for the whole-zone bulk mode, issue #1279)'
                );
            }
            // CR 400.1 — a card picked out of the hand OR the graveyard is
            // put onto the battlefield from whichever zone holds it; no other
            // shape or destination reads the two-zone source.
            if (
                entry.from === "hand-or-graveyard" &&
                (!hasCards || entry.to !== "battlefield")
            ) {
                errors.push(
                    'from: "hand-or-graveyard" is only valid with "cards" and to: "battlefield"'
                );
            }
            if (hasCards) {
                if (!("player" in entry)) {
                    errors.push('field "player" is required with "cards"');
                }
                if (!("from" in entry)) {
                    errors.push('field "from" is required with "cards"');
                }
                // issue #1151 (closing #1120 gap 3) — `bind` snapshots the
                // permanent that just entered the battlefield; issue #10557
                // widens it to `to: "exile"`, the card that just landed in a
                // public zone (CR 400.2) — "create a token that's a copy of
                // the exiled card". A library/hand/graveyard destination has
                // nothing the snapshot readers locate, so it stays refused.
                if (
                    "bind" in entry &&
                    entry.to !== "battlefield" &&
                    entry.to !== "exile"
                ) {
                    errors.push(
                        'field "bind" is only valid with "cards" and to: "battlefield" or "exile"'
                    );
                }
                // CR 110.2a — "under your control" names the controller of
                // the permanent the pick becomes; a hand pick is the owner's
                // own put (Sneak Attack), never another player's.
                if (
                    "controller" in entry &&
                    (entry.to !== "battlefield" ||
                        entry.from === "hand" ||
                        entry.from === "hand-or-graveyard")
                ) {
                    errors.push(
                        'field "controller" is only valid with "cards", to: "battlefield" and a from other than "hand"'
                    );
                }
                // issue #1947 — `linkToSource` stamps `linkExileToSource` on
                // every moved card; only meaningful when the destination
                // actually IS exile (Skyship Weatherlight's search-and-exile
                // sweep).
                if ("linkToSource" in entry && entry.to !== "exile") {
                    errors.push(
                        'field "linkToSource" is only valid with "cards" and to: "exile" (issue #1947)'
                    );
                }
            }
            if (
                "untilSourceLeaves" in entry &&
                (!hasCards ||
                    entry.to !== "exile" ||
                    entry.linkToSource !== true)
            ) {
                errors.push(
                    'field "untilSourceLeaves" is only valid with "cards", to: "exile" and linkToSource: true (CR 610.3b)'
                );
            }
            if ("linkToSource" in entry && !hasCards && !hasTarget) {
                errors.push(
                    'field "linkToSource" is only valid on the "cards" or "target" shape (issue #1947 / #1323)'
                );
            }
            if (hasTarget && "linkToSource" in entry && entry.to !== "exile") {
                errors.push(
                    'field "linkToSource" is only valid with "target" and to: "exile" (issue #1323)'
                );
            }
            // issue #1967 — the FIFTH shape: a positional graveyard pick
            // (`target: { zone: "graveyard", position: "top", … }`). It rides
            // the `target` field but shares NONE of the announced-slot
            // shape's extra fields: `from` is intrinsic (always the
            // graveyard), and `position` (the numeric library insert, #1726)
            // is a different concept entirely — a positional graveyard pick
            // never names a library slot. `to: "library-top"` is likewise
            // meaningless here (that destination belongs to the `cards`
            // tutor-to-top shape). Rejected explicitly so a script that
            // combines them fails CLOSED at authoring time instead of
            // silently dropping the field at runtime.
            const isPositionalTarget =
                hasTarget && isZonePositionSelector(entry.target);
            if (isPositionalTarget) {
                if ("from" in entry) {
                    errors.push(
                        'field "from" is not valid with a positional graveyard "target" — the source zone is intrinsic (issue #1967)'
                    );
                }
                if ("position" in entry) {
                    errors.push(
                        'field "position" (the numeric library insert) is not valid with a positional graveyard "target" (issue #1967)'
                    );
                }
                if (entry.to === "library-top") {
                    errors.push(
                        'to: "library-top" is not valid with a positional graveyard "target" (issue #1967)'
                    );
                }
            }
            // issue #1323 — the SIXTH shape: the linked-exile selector
            // (`target: { exiledWithSource: true }`). Like the positional
            // shape, its source zone is intrinsic (always exile) — `from` /
            // `position` / `to: "library-top"` are all meaningless here.
            if (isExiledWithSourceTarget) {
                if ("from" in entry) {
                    errors.push(
                        'field "from" is not valid with an exiledWithSource "target" — the source zone is intrinsic (issue #1323)'
                    );
                }
                if ("position" in entry) {
                    errors.push(
                        'field "position" is not valid with an exiledWithSource "target" (issue #1323)'
                    );
                }
                if (entry.to === "library-top") {
                    errors.push(
                        'to: "library-top" is not valid with an exiledWithSource "target" (issue #1323)'
                    );
                }
            }
            if (hasTarget) {
                if ("player" in entry) {
                    errors.push('field "player" is not valid with "target"');
                }
                // issue #1469 — the RETURN-A-DEPARTED-OBJECT shape. `from` is
                // otherwise inferred from the object's kind; it is legal on
                // the `target` shape ONLY to name the zone a snapshot `ref`'s
                // object left the battlefield FOR, and only for a reanimating
                // return (`to: "battlefield"`). An announced target slot never
                // needs it (its zone comes from the requirement), so `from`
                // requires a `ref` selector.
                if (
                    !isPositionalTarget &&
                    !isExiledWithSourceTarget &&
                    "from" in entry
                ) {
                    // issue #2390 — `"hand"` joins them as the NINJUTSU source
                    // (CR 702.49a, "Put this card onto the battlefield from
                    // your hand"). Unlike the other two it names a zone the
                    // object never left, and it must be DECLARED: the shipped
                    // cards that reanimate their own `$source` from a graveyard
                    // name no `from`, and inferring a hand source when the pile
                    // lookup misses would move THEIR card once it reached hand
                    // (CR 400.7 — a new object).
                    if (
                        entry.from !== "graveyard" &&
                        entry.from !== "exile" &&
                        entry.from !== "hand"
                    ) {
                        errors.push(
                            'field "from" with "target" accepts only "graveyard", "exile" or "hand"'
                        );
                    }
                    // CR 603.7a + CR 700.4 — a card that died exiled out of
                    // the graveyard by the delayed trigger that watched it
                    // die. CR 400.7 — and a graveyard card a sweep over the
                    // announced set (`forEach { set: "targets", zone:
                    // "graveyard" }`) returns to its owner's hand or shuffles
                    // into its owner's library (CR 701.24a).
                    if (
                        entry.to !== "battlefield" &&
                        !(
                            entry.from === "graveyard" &&
                            (entry.to === "exile" ||
                                entry.to === "hand" ||
                                entry.to === "library")
                        )
                    ) {
                        errors.push(
                            'field "from" is only valid with "target" and to: "battlefield", or from: "graveyard" with to: "exile", "hand" or "library"'
                        );
                    }
                    const sel = entry.target as
                        | Record<string, unknown>
                        | undefined;
                    if (!sel || !("ref" in sel)) {
                        errors.push(
                            'field "from" requires "target" to be a snapshot ref (e.g. { ref: "$a" }) — an announced target slot infers its own zone'
                        );
                    }
                }
                // issue #1726 — the positional library insert (battlefield →
                // library, Teferi's −3 "third from the top"). `position` is
                // meaningful only with to: "library"; omitted, a battlefield
                // permanent goes on TOP (position 1 — the "put on top of its
                // owner's library" default), and a graveyard-card target
                // keeps the historical moveCardById path (Worldspine Wurm's
                // shuffle-in, which follows with a shuffle anyway).
                if (
                    !isPositionalTarget &&
                    !isExiledWithSourceTarget &&
                    "position" in entry &&
                    entry.to !== "library"
                ) {
                    errors.push(
                        'field "position" is only valid with "target" and to: "library" (issue #1726)'
                    );
                }
            }
            if ("position" in entry && !hasTarget) {
                errors.push(
                    'field "position" is only valid on the "target" shape (issue #1726)'
                );
            }
            // issue #2993 — `entersAs` is consumed by the reanimation branch of
            // the `target`-shape executor (`returnToBattlefield`'s entry stamp)
            // and by nothing else. Rejected everywhere else so a script that
            // asks for a type line the runtime would silently drop fails at
            // authoring time — the `cards` shape's own battlefield branch and
            // the `forEach { simultaneous }` batch primitive do NOT carry it.
            if (
                "entersAs" in entry &&
                (!hasTarget || entry.to !== "battlefield")
            ) {
                errors.push(
                    'field "entersAs" is only valid with "target" and to: "battlefield" (issue #2993)'
                );
            }
            // CR 205.1b — `entersAlsoAs` rides the same stamp seam as
            // `entersAs`: the `target` shape's reanimation branch, and the
            // exile-return batch whose body is a `target: { ref: "$each" }`.
            if (
                "entersAlsoAs" in entry &&
                (!hasTarget || entry.to !== "battlefield")
            ) {
                errors.push(
                    'field "entersAlsoAs" is only valid with "target" and to: "battlefield"'
                );
            }
            // CR 122.6 — `entersWithCounters` rides the entry funnel's
            // `entryCounters` slot, reached by the `target` shape's
            // reanimation branch and by every `cards` shape battlefield entry.
            if (
                "entersWithCounters" in entry &&
                (!(hasTarget || hasCards) || entry.to !== "battlefield")
            ) {
                errors.push(
                    'field "entersWithCounters" is only valid with to: "battlefield" on "target" or "cards"'
                );
            }
            // CR 303.4f — `attachTo` rides the same reanimation branch as
            // `entersAs` and nothing else consumes it.
            if (
                "attachTo" in entry &&
                (!hasTarget || entry.to !== "battlefield")
            ) {
                errors.push(
                    'field "attachTo" is only valid with "target" and to: "battlefield" (CR 303.4f)'
                );
            }
            // issue #1279 — the whole-zone bulk shape: required `player`/
            // `from`, and none of the single-object fields (`bind`,
            // `controller`, `tapped`) make sense with no single object to
            // act on. Restricted to the four PLAIN zones on both `from`/`to`
            // — no `to: "battlefield"` (that reanimation path is the
            // existing `forEach { set: "graveyard" }` + `simultaneous`
            // idiom) and no `to: "library-top"` (meaningless with no pick
            // list to order).
            if ("bindAll" in entry && !hasBulk && !hasFromZones) {
                errors.push(
                    'field "bindAll" is only valid for the whole-zone bulk mode or the "fromZones" sweep (no "target"/"cards") — issue #3812'
                );
            }
            if ("faceDown" in entry && !hasBulk && !hasCards) {
                errors.push(
                    'field "faceDown" is only valid for the whole-zone bulk mode or the "cards" shape (CR 406.3)'
                );
            }
            // CR 406.3 — only an exile is "face down", and only a card
            // arriving from a hidden-or-graveyard zone can be hidden by it.
            // Whole-zone: `from: "hand"` only, for now: the per-card face-down
            // primitive emits one CARDS_EXILED per card, and a library or
            // graveyard sweep must be ONE exile occurrence to "one or more
            // cards" watchers (issue #1558). No hand-exile watcher exists, so
            // hand is exact. The `cards` shape: a searched card, `from:
            // "library"` — the tutor's "exile it face down".
            const faceDownFrom = hasCards ? "library" : "hand";
            if (
                entry.faceDown === true &&
                (entry.to !== "exile" || entry.from !== faceDownFrom)
            ) {
                errors.push(
                    `field "faceDown" requires from: "${faceDownFrom}" and to: "exile" (CR 406.3)`
                );
            }
            // CR 608.2c — the `cards` shape counts the picked cards that
            // reached a plain zone ("put into your graveyard this way").
            const countsPickedMove =
                hasCards &&
                isMovableZone(entry.to) &&
                entry.from !== "hand-or-graveyard";
            if ("bindCount" in entry && !hasBulk && !countsPickedMove) {
                errors.push(
                    'field "bindCount" is only valid for the whole-zone bulk mode, or the "cards" shape moving to a plain zone (library, hand, graveyard, exile) — the other shapes move a chosen or filtered subset and bind the cards themselves (issue #4302)'
                );
            }
            if (hasBulk) {
                if (!("player" in entry)) {
                    errors.push(
                        'field "player" is required for the whole-zone bulk mode (no "target"/"cards")'
                    );
                }
                if (!("from" in entry)) {
                    errors.push(
                        'field "from" is required for the whole-zone bulk mode (no "target"/"cards")'
                    );
                }
                if ("bind" in entry) {
                    errors.push(
                        'field "bind" is not valid for the whole-zone bulk mode — there is no single object to snapshot'
                    );
                }
                if ("controller" in entry) {
                    errors.push(
                        'field "controller" is not valid for the whole-zone bulk mode'
                    );
                }
                if ("tapped" in entry) {
                    errors.push(
                        'field "tapped" is not valid for the whole-zone bulk mode'
                    );
                }
                if (entry.to === "battlefield" || entry.to === "library-top") {
                    errors.push(
                        `to: "${entry.to}" is not valid for the whole-zone bulk mode — only "library" / "hand" / "graveyard" / "exile"`
                    );
                }
            }
            // issue #1104 — the FOURTH shape: a filter-driven bulk sweep
            // across one or more zones (Lobotomy). Required `player` +
            // `filter`; none of the single-object fields make sense (no
            // single object to snapshot/tap/reassign control of — mirrors
            // the whole-zone bulk shape's own restrictions exactly).
            // Restricted to the four PLAIN zones on `to` for the same reason
            // the whole-zone shape is: no `to: "battlefield"` reanimation
            // branch (that's the `forEach { set: "graveyard" }` idiom) and no
            // `to: "library-top"` (meaningless with no ordered pick list).
            if (hasFromZones) {
                if (!("player" in entry)) {
                    errors.push('field "player" is required with "fromZones"');
                }
                if (!("filter" in entry)) {
                    errors.push('field "filter" is required with "fromZones"');
                }
                if ("bind" in entry) {
                    errors.push(
                        'field "bind" is not valid with "fromZones" — there is no single object to snapshot'
                    );
                }
                if ("controller" in entry) {
                    errors.push(
                        'field "controller" is not valid with "fromZones"'
                    );
                }
                if ("tapped" in entry) {
                    errors.push('field "tapped" is not valid with "fromZones"');
                }
                if ("from" in entry) {
                    errors.push(
                        'field "from" is not valid with "fromZones" — use "fromZones" itself (plural, no singular "from")'
                    );
                }
                // CR 701.23a / 701.23b — a library is SEARCHED: the searcher
                // need not find every match and search triggers fire, which a
                // sweep cannot give. That leg is a `search-library` choice.
                if (
                    Array.isArray(entry.fromZones) &&
                    entry.fromZones.includes("library")
                ) {
                    errors.push(
                        '"fromZones" may not list "library" — searching a library is a choice(kind: "search-library") followed by a "cards" moveZone (CR 701.23b)'
                    );
                }
                if (entry.to === "battlefield" || entry.to === "library-top") {
                    errors.push(
                        `to: "${entry.to}" is not valid with "fromZones" — only "library" / "hand" / "graveyard" / "exile"`
                    );
                }
            }
            // issue #1323 — the SIXTH shape reuses the SAME sibling `filter`
            // field the FOURTH (`fromZones`) shape already declares, rather
            // than adding a second field name for an identical purpose
            // (narrowing by type — "a CREATURE card exiled with ~").
            if (
                "filter" in entry &&
                !hasFromZones &&
                !isExiledWithSourceTarget
            ) {
                errors.push(
                    'field "filter" is only valid with "fromZones" or an exiledWithSource "target" (issue #1323)'
                );
            }
            if ("controller" in entry && entry.to !== "battlefield") {
                errors.push(
                    'field "controller" is only valid with to: "battlefield"'
                );
            }
            // `tapped` (CR 110.5a) is meaningful on either object-selecting
            // shape, but only for a card ENTERING the battlefield. issue #1469
            // extends it from `cards` to `target` (the departed-object return
            // — needed by the earthbend return clause, #1468-B).
            if ("tapped" in entry && (hasBulk || entry.to !== "battlefield")) {
                errors.push(
                    'field "tapped" is only valid with "cards"/"target" and to: "battlefield"'
                );
            }
            // issue #2390 — `attacking` (CR 506.3c) is narrower than `tapped`:
            // only the `target` shape, only into the battlefield. A printed
            // "enters attacking" clause always names ONE object (this card, a
            // token), never a picked set or a bulk sweep, and there is no
            // defender to inherit for a card that was never linked to one — so
            // widening it would create shapes with no CR reading.
            if (
                "attacking" in entry &&
                (!hasTarget || entry.to !== "battlefield")
            ) {
                errors.push(
                    'field "attacking" is only valid with "target" and to: "battlefield"'
                );
            }
            // issue #1125 — "library-top" is the search-then-shuffle-then-top
            // tutor destination, meaningless outside the `cards` shape (a
            // `target`-shape object has no "put it on top" primitive) and
            // meaningless from any source other than the library itself (the
            // picked card never left the library — a search only chooses).
            // issue #2713 — the announced-slot / bare-ref `target` shape ALSO
            // accepts it ("put target creature card from your graveyard on top
            // of your library", Volrath's Stronghold): that carrier resolves a
            // single object and the interpreter can reposition it with
            // `putLibraryCardsOnTop`, which is exactly what the generic
            // `moveCardById` library leg cannot do (it pushes — the bottom).
            // The two OTHER `target` carriers (positional graveyard, linked
            // exile) still reject it, above.
            if (entry.to === "library-top") {
                if (!hasCards && !hasTarget) {
                    errors.push(
                        'to: "library-top" is only valid with "cards" or "target"'
                    );
                } else if (hasCards && entry.from !== "library") {
                    errors.push('to: "library-top" requires from: "library"');
                }
            }
            // CR 401.4 (issue #11071) — "put the rest on the bottom of your
            // library in a random order": an in-place reorder of bound ids
            // that are STILL in the library, so only the `cards` shape names
            // them and only `from: "library"` is coherent (a card arriving
            // from another zone is the cascade-style move, not "the rest").
            // The entry-only fields (`tapped`, `controller`, `bind`,
            // `entersWithCounters`) and the exile-only ones are already
            // refused off their own destinations above.
            if (entry.to === "library-bottom-random") {
                if (!hasCards) {
                    errors.push(
                        'to: "library-bottom-random" is only valid with "cards" — it bottoms the bound window\'s remainder (CR 401.4)'
                    );
                } else if (entry.from !== "library") {
                    errors.push(
                        'to: "library-bottom-random" requires from: "library" — the rest of a looked-at window never left it'
                    );
                }
            }
            return errors;
        },
    },
    // CR 613.4c (issue #840) — a temporary P/T buff (layer 7c). `target` is an
    // object selector (announced slot, `$source`, or a forEach `$each`);
    // `power`/`toughness` are SIGNED values (a negative shrinks); `duration` is
    // the phase boundary at which the buff expires (CR 611.2).
    pump: {
        required: {
            target: isObjectSelector,
            power: isSignedEffectValue,
            toughness: isSignedEffectValue,
            duration: isDurationSpec,
        },
    },
    // CR 613.4b layer 7b (issue #1318) — SET a permanent's base P/T to a fixed
    // value for `duration`. `power`/`toughness` are OPTIONAL non-negative-int
    // characteristics (0 is legal, CR 107.4b); at least one is required (an
    // omitted stat is left untouched — Island of Wak-Wak's power-only set).
    setBasePT: {
        required: {
            target: isObjectSelector,
        },
        optional: {
            power: isNonNegativeInt,
            toughness: isNonNegativeInt,
            // CR 611.2a (issue #1746) — omitted is INDEFINITE.
            duration: isDurationSpec,
        },
        check: (entry) =>
            entry.power === undefined && entry.toughness === undefined
                ? ['at least one of "power" / "toughness" is required']
                : [],
    },
    // CR 122 (issue #841) — put/remove counters on a permanent. `action`
    // selects the direction; `counter` is the free-form counter type; `target`
    // is an object selector (announced slot, `$source`, or a forEach `$each`);
    // `count` is the number of counters (a positive literal, a `ref`, or a
    // `count`).
    counters: {
        required: {
            action: isCounterAction,
            counter: isNonEmptyString,
            target: isObjectSelector,
            count: isEffectValue,
        },
        optional: {
            // issue #1368 — NUMBER binding: how many counters the Op actually
            // put or removed ("for each charge counter removed this way").
            bindCount: bindingDeclaration("number"),
        },
    },
    // CR 122.1 (issue #14340) — one counter of a kind the controller picks on
    // resolution. No `counter` field: a named kind is the `counters` Op's.
    removeAnyCounter: {
        required: {
            target: isObjectSelector,
        },
        optional: {
            // NUMBER binding: how many counters were removed (0 or 1).
            bindCount: bindingDeclaration("number"),
        },
    },
    // CR 122.5 / 122.8 (issue #11428) — every counter of every kind from
    // `source` onto `onto`. `source` is a live object (a MOVE) or `{ departed:
    // true }` (a PUT from the departed object's last-known information),
    // which the ref pass admits only at a departure-trigger site.
    moveCounters: {
        required: {
            source: isCounterSource,
            onto: isObjectSelector,
        },
    },
    // CR 717.2a (issue #3234) — "this Class's level becomes N". `target` is an
    // object selector (announced slot, `$source` — the only shape a class level
    // bar uses — or a forEach `$each`); `level` is a LITERAL integer >= 2, the
    // number printed on the bar. Not an `EffectValue`: CR 717.2 prints the
    // level on the bar itself, so there is nothing to compute, and a computed
    // level would make "levels are gained one at a time" (CR 717.2a) a runtime
    // question rather than a structural one. 1 is rejected because it is the
    // level every permanent already has (CR 717.2d), so setting it is a no-op
    // the author did not mean to write.
    setLevel: {
        required: {
            target: isObjectSelector,
            level: isClassLevel,
        },
    },
    // CR 701.37a (issue #3217) — "Monstrosity N". `target` is an object
    // selector (`$source` — the printed shape — an announced slot or a forEach
    // `$each`); `count` is the N, any `EffectValue` so "Monstrosity X" (CR
    // 701.37c) composes.
    monstrosity: {
        required: {
            target: isObjectSelector,
            count: isEffectValue,
        },
    },
    // CR 702.171a — "This permanent becomes saddled until end of turn".
    // `target` is an object selector (`$source` — the printed shape — an
    // announced slot or a forEach `$each`); nothing else to parametrise.
    becomeSaddled: {
        required: {
            target: isObjectSelector,
        },
    },
    // CR 720.3a — "this Case becomes solved". Same shape as `becomeSaddled`.
    becomeSolved: {
        required: {
            target: isObjectSelector,
        },
    },
    // CR 723.3a (issue #3689) — "<this permanent> becomes prepared". `target`
    // is an object selector (`$source` — the printed shape — an announced slot
    // or a forEach `$each`). No other field: the designation is gained or the
    // CR 723.3a refusal makes it a no-op.
    becomePrepared: {
        required: {
            target: isObjectSelector,
        },
    },
    // CR 701.26 (issue #842) — tap/untap a permanent. `action` selects the
    // direction; `target` is an object selector (announced slot, `$source`, or
    // a forEach `$each`). No amount — a permanent is tapped or it isn't.
    // Optional `bind` (issue #1416) snapshots the permanent's power/toughness/
    // controller as last-known information (CR 608.2h) WITHOUT a zone change —
    // a normal "snapshot" binding, like destroy/exile (Backlash reads
    // `$bound.power` for a trailing dealDamage).
    tapUntap: {
        required: {
            action: isTapUntapAction,
            target: isObjectSelector,
        },
        optional: { bind: bindingDeclaration("snapshot") },
    },
    // CR 302.6 / 502.1 (PRD #795) — arm a one-shot "doesn't untap next untap
    // step" flag. `target` is an object selector (announced slot, `$source`, or
    // a forEach `$each`). No amount / duration — the one-shot scope is
    // intrinsic to the flag.
    skipNextUntap: {
        required: {
            target: isObjectSelector,
        },
    },
    // CR 502.3 (issue #5509) — "during your next untap step, return it to its
    // owner's hand." `target` is an object selector (announced slot, `$source`,
    // or a forEach `$each`). No amount / duration — one-shot, intrinsic.
    returnToHandAtNextUntap: {
        required: {
            target: isObjectSelector,
        },
    },
    // CR 701.19 (issue #846) — stack a regeneration shield on a permanent.
    // `target` is an object selector (announced slot, `$source`, or a forEach
    // `$each`). No amount / duration — one shield per Op, consumed by the next
    // destroy event and expiring at CLEANUP (CR 514.2 / 614.5).
    regenerate: {
        required: {
            target: isObjectSelector,
        },
    },
    // CR 702.26b (issue #4573) — phase a permanent out. `target` is an object
    // selector (announced slot, `$source`, or a forEach `$each`). No return
    // condition: bare "phases out" returns at its controller's next untap step.
    phaseOut: {
        required: {
            target: isObjectSelector,
        },
    },
    preventRegeneration: {
        required: {
            target: isObjectSelector,
        },
    },
    // CR 701.14a (issue #2013) — two creatures fight. Both combatants are
    // object selectors; neither defaults (the source fights by naming
    // `$source`).
    fight: {
        required: {
            creature: isObjectSelector,
            other: isObjectSelector,
        },
    },
    // CR 614.1a (issue #1095) — arm a one-shot "if it would die this turn,
    // exile it instead" replacement. `target` is an object selector (announced
    // slot, `$source`, or a forEach `$each`). No duration — the one-shot,
    // turn-scoped lifetime is intrinsic to the flag (cleared at CLEANUP,
    // CR 514.2), mirroring `preventRegeneration` right above.
    exileOnDeath: {
        required: {
            target: isObjectSelector,
        },
        // CR 614.1a — "permanent dealt damage by this spell": a planeswalker
        // that dies (CR 704.5i) is exiled too.
        optional: { planeswalkers: isBoolean },
    },
    // CR 614.1a (issue #8165) — the persistent "if it would leave the
    // battlefield, exile it instead" replacement. No duration: the lifetime is
    // the object's own (CR 400.7).
    exileOnLeave: {
        required: {
            target: isObjectSelector,
        },
    },
    // CR 615.12 / 614.9 (issue #2231) — lock a permanent so damage dealt TO it
    // this turn can't be prevented or dealt instead to another permanent or
    // player (Whippoorwill). `target` is an object selector (announced slot,
    // `$source`, or a forEach `$each`). No duration and no per-clause split:
    // the turn scope is intrinsic to the flag and no printed card locks only
    // half of the sentence at this scope (the per-EVENT leg does split them —
    // `dealDamage`'s `unpreventable` / `unredirectable`).
    lockDamage: {
        required: {
            target: isObjectSelector,
        },
    },
    // CR 615.12 (issue #3303) — the GAME-scoped sibling of `lockDamage`: no
    // damage can be prevented this turn, from any source and to any recipient
    // (Stomp). No fields at all: the clause names no source, no recipient and
    // no duration but the turn, so an object selector here would be a lie
    // about the scope. Prevention only — CR 614.9 redirection is untouched.
    suppressDamagePrevention: {
        required: {},
    },
    // CR 510.1c (issue #1283) — mark a permanent to assign no combat damage
    // this turn. `target` is an object selector (announced slot, `$source`, or
    // a forEach `$each`). No other fields.
    markAssignsNoCombatDamage: {
        required: {
            target: isObjectSelector,
        },
    },
    // CR 709.5f/5g — unlock / lock a half of a permanent split card. `target`
    // is an object selector; which half is chosen at resolution, never
    // declared on the Op.
    unlockHalf: {
        required: {
            target: isObjectSelector,
        },
    },
    lockHalf: {
        required: {
            target: isObjectSelector,
        },
    },
    // CR 701.27 / 712 (issue #1210) — transform a permanent. `target` is an
    // object selector (announced slot, `$source`, or a forEach `$each`). No
    // other fields — CR 712.6a's toggle (front→back / back→front) is
    // determined at RESOLUTION time by the permanent's own `transformed`
    // flag, not declared on the Op.
    transform: {
        required: {
            target: isObjectSelector,
        },
    },
    // CR 712 / 400.7 / 306.5b (issue #2380) — exile a permanent and return it
    // to the battlefield transformed. `target` is an object selector
    // (announced slot, `$source`, or a forEach `$each`). `controller` (issue
    // #2399) names who it returns UNDER: omitted is its OWNER, the ORI
    // flip-walker template's "under his owner's control"; Fable of the
    // Mirror-Breaker's chapter III says "under YOUR control" and passes
    // `"controller"`. The FACE is not a per-card choice — it is fixed by the
    // card's own `backFace`.
    exileAndReturnTransformed: {
        required: {
            target: isObjectSelector,
        },
        optional: {
            controller: isPlayerRef,
        },
    },
    // CR 701.42a (issue #3341) — the counterpart a meld ability names. A
    // battlefield selector, so its battlefield-only filter fields are admitted;
    // live combat state included (issue #8176: Mishra, Claimed by Gix melds only
    // with a Phyrexian Dragon Engine that is ATTACKING).
    meld: {
        required: {
            partner: (value: unknown) =>
                isCardFilter(value, {
                    allowControlledSinceTurnStart: true,
                    allowLiveState: true,
                }),
        },
        // CR 508.4 — "It enters tapped and attacking".
        optional: {
            entersTapped: isBoolean,
            entersAttacking: isBoolean,
        },
    },
    // CR 111 / 701.7 (issue #847) — create token permanents. `token` is the
    // JSON-pure token spec (EffectTokenSpec — name + types required, the rest
    // optional; staticEffects deliberately excluded, not JSON-expressible);
    // `controller` names who gets the tokens (controller / announced slot /
    // forEach `$each`); `count` is an optional EffectValue (default 1) for a
    // count-scaled token creation. `bind` snapshots the LAST token; `bindAll`
    // binds every created token as a PICKS binding (Mobilize's "sacrifice
    // them", CR 702.181a).
    createToken: {
        required: {
            token: isEffectTokenSpec,
            controller: isPlayerRef,
        },
        optional: {
            count: isEffectValue,
            bind: bindingDeclaration("snapshot"),
            bindAll: bindingDeclaration("picks"),
            // CR 303.4i — what an Aura token enters attached to.
            attachTo: isObjectSelector,
        },
        check: (entry) => {
            const token = entry.token as Record<string, unknown> | undefined;
            const isAuraToken = token?.enchant !== undefined;
            return isAuraToken === (entry.attachTo !== undefined)
                ? []
                : [
                      'field "attachTo" and "token.enchant" require each other: an Aura token enters attached to an object (CR 303.4i)',
                  ];
        },
    },
    // CR 707.2 + CR 111.1 (issue #1459) — create token COPIES of a runtime
    // source permanent. `source` is an object selector (an announced target
    // slot OR a `ref` to an earlier binding in the same script); `controller`
    // names who gets the copies; `count` is an optional EffectValue (default
    // 1) for a count-scaled creation; `bind` snapshots the last created copy.
    createTokenCopy: {
        required: {
            source: isObjectSelector,
            controller: isPlayerRef,
        },
        optional: {
            count: isEffectValue,
            bind: bindingDeclaration("snapshot"),
            bindAll: bindingDeclaration("picks"),
            // CR 508.4 (issue #1195) — Satya, Aetherflux Genius's "tapped
            // and attacking" token-copy entry flags.
            entersTapped: isBoolean,
            entersAttacking: isBoolean,
            // CR 707.2 (issue #2339) — the "except" clause's copiable-value
            // overrides (Eternalize / Embalm).
            except: isCopyExceptClause,
        },
    },
    // CR 707.2 / 611.2a (issue #3236) — an existing permanent becomes a copy
    // of another. `target` (the recipient) and `source` (the copied object)
    // are object selectors; `except` is the shared CR 707.9 clause; `duration`
    // omitted is indefinite. Both selectors naming the SAME announced slot is
    // rejected: a permanent copying itself is a no-op the author cannot mean.
    // `source` may also be the typed linked exile pile (CR 607.2a);
    // `forAsLongAs` (CR 611.2b) is the attachment duration, exclusive with
    // the phase-boundary `duration`.
    becomeCopy: {
        required: {
            target: isObjectSelector,
            source: (v: unknown) =>
                isObjectSelector(v) || isTypedExiledWithSourceSelector(v),
        },
        optional: {
            except: isCopyExceptClause,
            duration: isDurationSpec,
            forAsLongAs: (v: unknown) => v === "source-remains-attached",
        },
        check: (entry) => [
            ...(JSON.stringify(entry.target) === JSON.stringify(entry.source)
                ? [
                      'fields "target" and "source" name the same object — a permanent cannot become a copy of itself (CR 707.2)',
                  ]
                : []),
            ...(entry.duration !== undefined && entry.forAsLongAs !== undefined
                ? [
                      'fields "duration" and "forAsLongAs" are exclusive — one copy effect has one duration (CR 611.2)',
                  ]
                : []),
        ],
    },
    // CR 114 (issue #1221) — create a command-zone emblem. `emblem` is a
    // non-empty registry key (the closure-bearing definition lives in
    // `convex/cards/emblems.ts`); `controller` (default "controller") is the
    // emblem's owner.
    emblem: {
        required: {
            emblem: (v: unknown) => typeof v === "string" && v.length > 0,
        },
        optional: { controller: isPlayerRef },
    },
    // CR 726.1 (issue #1199) — crown a player the monarch. `controller`
    // (default "controller") names who is crowned.
    becomeMonarch: {
        required: {},
        optional: { controller: isPlayerRef },
    },
    // CR 613.1b (issue #848) — change control of a permanent (layer 2).
    // `target` is the permanent whose control changes (announced slot,
    // `$source`, or a forEach `$each`); `controller` names who gains control
    // (controller / announced slot / relative player); `duration` is the
    // optional JSON-pure "for as long as" discriminator (absent = indefinite).
    gainControl: {
        required: {
            target: isObjectSelector,
            controller: isPlayerRef,
        },
        optional: { duration: isGainControlDuration },
    },
    // CR 700.2 / 601.2b (issue #849) — modal "choose one". `modes` is a
    // non-empty list of `{ label, effects }` (SHAPE checked here; each mode's
    // Op-list validity is checked by the recursive branch pass, like an `if`
    // branch); `prompt` is the choice header; `player` (optional) names the
    // chooser (default the resolving controller).
    optionChoice: {
        required: {
            modes: isModeList,
            prompt: isNonEmptyString,
        },
        optional: { player: isPlayerRef },
    },
    // CR 705 (issue #851) — flip a coin, run the win / loss branch. `win` /
    // `loss` are each `{ consequence, effects }` (SHAPE checked here; each
    // branch's Op-list validity is checked by the recursive branch pass, like an
    // optionChoice mode); `player` (optional) names the flipping player (default
    // the resolving controller).
    coinFlip: {
        required: {
            win: isCoinFlipBranch,
            loss: isCoinFlipBranch,
        },
        optional: { player: isPlayerRef },
    },
    // CR 705.1–705.2 (issue #3813, ADR 0144) — a bounded coin-flip SERIES
    // whose results are bound as numbers. No nested body: the loop is the
    // Op's own, never grammar. A series with neither bound would never end
    // (no `count`, no stop) and one nothing reads back is a no-op, so both
    // are rejected here rather than behaving silently at runtime.
    coinFlipSeries: {
        required: {},
        optional: {
            player: isPlayerRef,
            count: isNominationBound,
            untilLoss: (v: unknown) => v === true,
            bindFlips: bindingDeclaration("number"),
            bindWins: bindingDeclaration("number"),
            bindLosses: bindingDeclaration("number"),
        },
        check: (entry) => {
            const errors: string[] = [];
            if (entry.count === undefined && entry.untilLoss !== true)
                errors.push(
                    'needs "count" or "untilLoss" — a series with neither has no end (ADR 0144)'
                );
            const names = [
                entry.bindFlips,
                entry.bindWins,
                entry.bindLosses,
            ].filter((n): n is string => typeof n === "string");
            if (names.length === 0)
                errors.push(
                    'needs at least one of "bindFlips" / "bindWins" / "bindLosses" — a series nothing reads back is a no-op (ADR 0144)'
                );
            if (new Set(names).size !== names.length)
                errors.push("binds the same name twice");
            return errors;
        },
    },
    // CR 611.2a / 613.1f (issue #843) — grant a keyword static ability to a
    // permanent for a limited duration (layer 6). `ability` is the free-form
    // keyword granted; `target` is an object selector (announced slot,
    // `$source`, or a forEach `$each`); `duration` is the phase boundary at
    // which the grant expires (CR 611.2).
    grantAbility: {
        required: {
            target: isObjectSelector,
        },
        optional: {
            ability: isNonEmptyString,
            grantedActivatedId: isNonEmptyString,
            grantedTriggeredId: isNonEmptyString,
            // CR 508.1d (issue #1972) — "attacks each combat if able".
            attackRequirement: (v: unknown) => v === true,
            // CR 508.1d (issue #3247) — "attacks THAT PLAYER if able".
            defender: isPlayerRef,
            // CR 611.2a — omitted is an INDEFINITE grant on ALL THREE
            // legs: keyword (`grantStaticAbilityPermanent`),
            // triggered (`grantTriggeredAbilityPermanent`) and
            // activated (`grantActivatedAbilityPermanent`).
            duration: isDurationSpec,
            // CR 611.2c (issue #3379) — the granted template's frozen payload.
            capture: isGrantCaptureMap,
        },
        // Exactly one payload: a keyword static grant (`ability`) OR an
        // activated-ability grant (`grantedActivatedId`, a `grantTemplates[]`
        // id on the resolving source, issue #738) OR a triggered-ability grant
        // (`grantedTriggeredId`, a `triggeredGrantTemplates[]` id on the
        // resolving source, issue #1665).
        check: (op) => {
            const hasKeyword = "ability" in op;
            const hasActivated = "grantedActivatedId" in op;
            const hasTriggered = "grantedTriggeredId" in op;
            const hasAttackRequirement = "attackRequirement" in op;
            const payloads = [
                hasKeyword,
                hasActivated,
                hasTriggered,
                hasAttackRequirement,
            ].filter(Boolean).length;
            if (payloads !== 1) {
                return [
                    'requires exactly one of "ability", "grantedActivatedId", "grantedTriggeredId" or "attackRequirement"',
                ];
            }
            if ("defender" in op && !hasAttackRequirement) {
                return ['"defender" is only valid with "attackRequirement"'];
            }
            if ("capture" in op && !hasTriggered) {
                return [
                    '"capture" is only valid with "grantedTriggeredId" — only a granted triggered ability reads a frozen payload (CR 611.2c)',
                ];
            }
            return [];
        },
    },
    // CR 613.1f layer 6 (issue #2125) — a permanent LOSES one keyword. The
    // removal twin of `grantAbility`'s keyword leg: `target` is an object
    // selector (announced slot, `$source`, or a forEach `$each`), `ability`
    // the ONE keyword removed, `duration` optional (CR 611.2a — omitted is
    // indefinite).
    loseAbility: {
        required: {
            target: isObjectSelector,
            ability: isNonEmptyString,
        },
        optional: { duration: isDurationSpec },
    },
    // CR 613.1d layer 4 (issue #1194) — add a subtype to a permanent
    // INDEFINITELY, in addition to its other types. `target` is an object
    // selector (announced slot, `$source`, or a forEach `$each`); `subtype`
    // is the added subtype string. No `duration` — the effect is generated
    // by a resolving ability (CR 611.2c) and never expires on its own. A
    // `duration`, when given, ends it at that boundary instead.
    addSubtype: {
        required: {
            target: isObjectSelector,
            subtype: isNonEmptyString,
        },
        optional: {
            enchantRestriction: isEnchantRestrictionSpec,
            duration: isDurationSpec,
            whileCounter: isNonEmptyString,
        },
        // CR 303.4 — "What an Aura can be attached to is defined by its
        // enchant keyword ability": an enchant clause is only meaningful on an
        // object that is an Aura, and this Op is the only thing that can make
        // one at runtime. Fail-closed, because the failure is silent: stamped
        // on a non-Aura grant the restriction sits inert on the instance and
        // goes live the moment anything ELSE grants that permanent the Aura
        // subtype, with a clause nobody authored for it.
        check: (entry) => [
            ...(entry.enchantRestriction !== undefined &&
            entry.subtype !== "Aura"
                ? [
                      '"enchantRestriction" is only valid with subtype "Aura" (CR 303.4)',
                  ]
                : []),
            ...(entry.enchantRestriction !== undefined &&
            entry.duration !== undefined
                ? [
                      '"duration" is not valid beside "enchantRestriction" (an Aura grant is permanent)',
                  ]
                : []),
            // CR 611.2a/b — an effect has ONE stated duration.
            ...(entry.whileCounter !== undefined &&
            (entry.duration !== undefined ||
                entry.enchantRestriction !== undefined)
                ? [
                      '"whileCounter" is exclusive with "duration" and "enchantRestriction" (CR 611.2b)',
                  ]
                : []),
        ],
    },
    // CR 613.1e layer 5 (issue #1083) — set a target's color(s). `target` is
    // an object selector (announced slot, `$source`, or a forEach `$each`);
    // `colors` is the new color set (empty array = colorless — legal);
    // `duration` is optional (meaningful for a permanent target only, ignored
    // for a spell — indefinite when omitted).
    setColor: {
        required: {
            target: isObjectSelector,
            colors: (v) => isStringArray(v, TOKEN_COLORS),
        },
        optional: { duration: isDurationSpec },
    },
    // CR 612.1 / 613.1c layer 3 (issue #2763) — a one-shot text change.
    // `target` is an object selector; `kinds` names the word families the
    // replaced word may come from (non-empty, no repeats); `duration` is
    // optional — omitted lasts indefinitely (CR 611.2a).
    addTextChange: {
        required: {
            target: isObjectSelector,
            kinds: (v) =>
                isNonEmptyStringArray(v, TEXT_CHANGE_KINDS) &&
                new Set(v as string[]).size === (v as string[]).length,
        },
        optional: { duration: isDurationSpec },
    },
    // CR 305.7 / 611.2 layer 4 (issue #1083, widened by #1746) — REPLACE a
    // permanent's subtypes. `target` is an object selector; `subtypes` is the
    // full replacement list; `duration` is OPTIONAL — present reverts at that
    // boundary (Orcish Farmer's "becomes a Swamp until …"), omitted replaces
    // INDEFINITELY (CR 611.2a — Figure of Destiny "becomes a Kithkin Spirit").
    setSubtype: {
        required: {
            target: isObjectSelector,
            // issue #3809 — or a bare `{ ref }`: a chosen type ("becomes
            // that type", Unnatural Selection). Binding existence and family
            // are checked by the ordered ref pass (a `subtype` position).
            subtypes: (v) =>
                isBareRef(v) || isSourceChosenSubtypeRef(v) || isStringArray(v),
        },
        check: (entry) => {
            const errors: string[] = [];
            // issue #3809 — the family is carried by the timed ledger row
            // only; the indefinite `setSubtypes` path has no family slot.
            if (
                "family" in entry &&
                !("duration" in entry) &&
                !("whileSourceRemains" in entry)
            ) {
                errors.push(
                    'field "family" requires "duration" or "whileSourceRemains"'
                );
            }
            // CR 611.2 — one duration: a phase boundary OR the source's
            // stay on the battlefield (CR 611.2b), never both.
            if ("duration" in entry && "whileSourceRemains" in entry) {
                errors.push(
                    'fields "duration" and "whileSourceRemains" are exclusive'
                );
            }
            // A chosen type is a CREATURE type (CR 205.3m) or a LAND type
            // (CR 205.3i): a `{ ref }` list must declare which, so the
            // runtime keeps only real types of that family (CR 205.1a).
            if (
                !Array.isArray(entry.subtypes) &&
                entry.family !== "creature" &&
                entry.family !== "land"
            ) {
                errors.push(
                    'a { ref } "subtypes" requires family: "creature" or "land" (CR 205.1a)'
                );
            }
            // A literal list under a declared family must be of that family:
            // the runtime keeps only its members, and a list filtered to
            // nothing would replace the family with no type at all.
            const table =
                entry.family === "creature"
                    ? CREATURE_SUBTYPES
                    : entry.family === "land"
                      ? LAND_SUBTYPES
                      : undefined;
            if (table !== undefined && Array.isArray(entry.subtypes)) {
                const tList = entry.subtypes as unknown[];
                for (let j = 0; j < tList.length; j++) {
                    const t = tList[j];
                    if (typeof t !== "string" || !table.has(t)) {
                        errors.push(
                            `"subtypes" member ${JSON.stringify(t)} is not a ${String(entry.family)} type (CR 205.3e)`
                        );
                    }
                }
            }
            return errors;
        },
        optional: {
            family: (v) => v === "creature" || v === "land",
            // CR 611.2a (issue #1746) — omitted REPLACES the subtypes
            // INDEFINITELY (Figure of Destiny's staged respec).
            duration: isDurationSpec,
            // CR 611.2b — "for as long as this creature remains on the
            // battlefield" (Tide Shaper).
            whileSourceRemains: (v) => v === true,
        },
    },
    // CR 208.2 / 611.1 (issue #1317) — turn a permanent into a creature.
    // `target` is an object selector; `power`/`toughness` are the animation's
    // base P/T (0 is legal — a characteristic, not a CR 107.1 amount);
    // `subtype`/`additionalTypes`/`grantedAbilities`/`colors` are optional;
    // `duration` is OPTIONAL — omitted means an INDEFINITE animation
    // (CR 611.2a, Earthbend N), present a temporary one (Mishra's Factory).
    // `colors` (layer 5, CR 613.1e) takes the SAME vocabulary as `setColor`'s
    // own list; unlike `setColor` an EMPTY array is rejected below, because
    // "becomes a colourless creature" is not a template any animate clause
    // uses and an accidental `[]` would silently blank a coloured permanent.
    animate: {
        required: {
            target: isObjectSelector,
        },
        optional: {
            power: isBaseStatValue,
            toughness: isBaseStatValue,
            subtype: isNonEmptyString,
            subtypes: (v) =>
                Array.isArray(v) && v.length > 0 && v.every(isNonEmptyString),
            // CR 205.3m (issue #10511) — "with all creature types".
            allCreatureTypes: (v) => v === true,
            additionalTypes: (v) => isStringArray(v, TOKEN_CARD_TYPES),
            grantedAbilities: (v) => isStringArray(v),
            grantedStaticId: isNonEmptyString,
            colors: (v) => isStringArray(v, TOKEN_COLORS),
            duration: isDurationSpec,
        },
        check: (entry) =>
            "power" in entry !== "toughness" in entry
                ? [
                      'fields "power" and "toughness" go together — omit both to keep the permanent\'s own P/T (CR 301.7b)',
                  ]
                : Array.isArray(entry.colors) && entry.colors.length === 0
                  ? [
                        'field "colors" must be non-empty — omit it to leave the printed colour alone (CR 105.2)',
                    ]
                  : [],
    },
    // CR 205.1a layer 4 (issue #2361) — SET a permanent's card types,
    // REPLACING every type it currently has, indefinitely (Oko, Thief of
    // Crowns' "+1 … becomes a green Elk creature": the artifact stops being an
    // artifact). `target` is an object selector; `types` is the full
    // replacement list and must be NON-EMPTY (CR 205.1 — every object has at
    // least one card type, so an empty list is not a legal type line, unlike
    // `setColor`'s empty-array "becomes colorless"). No `duration`: the timed
    // "becomes an artifact creature until end of turn" template is `animate`'s.
    setCardTypes: {
        required: {
            target: isObjectSelector,
            types: (v) => isNonEmptyStringArray(v, TOKEN_CARD_TYPES),
        },
        optional: {
            // Issue #10555 — a stated duration (CR 611.2a); omitted is the
            // indefinite set.
            duration: isDurationSpec,
        },
    },
    // CR 205.1b / 613.1d layer 4 (issue #3725) — ADD one card type "in
    // addition to its other types" (Ashnod's Transmogrant, Liquimetal
    // Coating). `target` is an object selector; `cardType` is ONE card type
    // (CR 205.2a); `duration` is optional (CR 611.2a — omitted is indefinite).
    addCardType: {
        required: {
            target: isObjectSelector,
            cardType: (v) => typeof v === "string" && TOKEN_CARD_TYPES.has(v),
        },
        optional: { duration: isDurationSpec },
    },
    // CR 613.1f layer 6 (issue #2361) — a permanent LOSES ALL ABILITIES,
    // indefinitely (Oko, Thief of Crowns' "+1: Target artifact or creature
    // loses all abilities …") or for a `duration` (CR 611.2a). `target` is an
    // object selector; deliberately no ability filter (a selective strip is
    // `keyword-remove`'s job, not this Op's).
    loseAllAbilities: {
        required: { target: isObjectSelector },
        optional: { duration: isDurationSpec },
    },
    // CR 613.1f layer 6 (issue #1562) — a permanent LOSES ALL ABILITIES for
    // as long as the resolving permanent remains on the battlefield
    // (Tishana's Tidebinder's counter-then-rider). `target` is an ANNOUNCED
    // TARGET SLOT (`isTargetRef`, the bare `{ target: n }` reader `counter`
    // uses), not the broader `isObjectSelector` `loseAllAbilities` above
    // takes — the countered-ability's stack item borrows its source
    // permanent's own battlefield id, so the announced slot resolves to the
    // permanent even though its kind says "spell". Optional `filter` gates
    // the strip on the target's LIVE battlefield characteristics, read
    // through the same battlefield-guaranteed reader `objectMatchesFilter`
    // uses (`toPermanentFilter` / `getBattlefieldIds`), so the same opt-in/
    // opt-out flags apply.
    loseAllAbilitiesWhileSourceRemains: {
        required: { target: isTargetRef },
        optional: {
            filter: (v) =>
                isCardFilter(v, {
                    allowHasAbility: true,
                    allowLiveState: true,
                    allowControlledSinceTurnStart: true,
                    rejectHiddenZoneFields: true,
                }),
        },
    },
    // CR 701.24 (issue #844) — shuffle a player's library, or (issue #11071,
    // CR 701.20e) LOOK at its top `count` cards. `action` picks which; `player`
    // names whose library (controller / announced slot / forEach `$each`).
    libraryLook: {
        required: {
            action: isLibraryLookAction,
            player: isPlayerRef,
        },
        // CR 701.20e (issue #11071) — `action: "look"`: how many top cards the
        // library's owner looks at, and the PICKS binding naming that window
        // for a later `choose-library-card` pick / `library-bottom-random`
        // move. Both belong to the look alone: a shuffle has no window.
        optional: {
            count: isEffectValue,
            bind: bindingDeclaration("picks"),
        },
        check: (entry) => {
            if (entry.action === "look") {
                return entry.count === undefined
                    ? [
                          'action "look" needs a "count" — how many top cards are looked at (CR 701.20e)',
                      ]
                    : [];
            }
            const errs: string[] = [];
            if (entry.count !== undefined) {
                errs.push(
                    '"count" is valid only with action: "look" — a shuffle (CR 701.24) has no looked-at window'
                );
            }
            if (entry.bind !== undefined) {
                errs.push(
                    '"bind" is valid only with action: "look" — it names the looked-at window, and a shuffle has none'
                );
            }
            return errs;
        },
    },
    // CR 608.2 / 701.24 (issue #898) — the resolving spell shuffles ITSELF
    // into its owner's library instead of the graveyard (Green Sun's Zenith).
    // No fields — it always redirects the currently-resolving stack item.
    shuffleSelfIntoLibrary: { required: {} },
    // CR 608.2n — the resolving spell returns ITSELF to its owner's hand
    // instead of the graveyard (View from Above). No fields — it always
    // redirects the currently-resolving stack item.
    returnSelfToHand: { required: {} },
    // CR 401.4 / 701.22 / 701.25 (issue #885) — look at / reorder the top of a
    // library through the suspending `orderTop` primitive. `player` names whose
    // library; `count` is how many top cards to look at; `destination` is where
    // the un-kept cards go. `prompt` is an optional choice header. The pick is
    // consumed internally by `orderTop`; `bindAll` binds its outcome.
    scryReorder: {
        required: {
            player: isPlayerRef,
            count: isEffectValue,
            destination: isLibraryDestination,
        },
        // `chooser` (issue #1532, fateseal) — the player who MAKES the top/bottom
        // decision, when that is not the library's owner (Jace, the Mind
        // Sculptor's +2 fateseal: the controller looks at TARGET player's
        // library). Omitted = the library owner chooses (ordinary Scry/Surveil).
        // `bindAll` — the cards a surveil put into the graveyard, a picks set.
        optional: {
            prompt: isNonEmptyString,
            chooser: isPlayerRef,
            bindAll: bindingDeclaration("picks"),
        },
        // CR 701.25a + CR 400.7j — only a surveil puts cards into a public
        // zone a later Op can find them in; a scry's bottomed cards are hidden.
        check: (entry) =>
            "bindAll" in entry && entry.destination !== "graveyard"
                ? [
                      'field "bindAll" is only valid with destination: "graveyard" (CR 701.25a)',
                  ]
                : [],
    },
    // CR 701.17 — mill: move the top `count` cards of a player's
    // library into their graveyard (deterministic; no choice). `player` names
    // whose library is milled; `count` is how many cards.
    // Optional `bind` snapshots the FIRST card that genuinely reached the
    // graveyard (Loafing Giant's "if a land card was milled this way"),
    // mirroring `discardAtRandom`'s bind shape exactly. Optional `bindAll`
    // binds that same set WHOLE as a PICKS binding (every id that reached the
    // graveyard, in mill order), the source a public-zone `choice.candidates`
    // reads to express "from among them". Optional `repeatWhile` mills `count`
    // again while the pass's milled cards meet the condition (Grindstone's
    // shared colour).
    mill: {
        required: {
            player: isPlayerRef,
            count: isEffectValue,
        },
        optional: {
            bind: bindingDeclaration("snapshot"),
            bindAll: bindingDeclaration("picks"),
            repeatWhile: isMillRepeatCondition,
        },
    },
    // CR 701.13 / 406.3 (issue #3235) — exile the top N of a library, face up.
    // `count` is OPTIONAL here (unlike `mill`'s, which is required): "exile the
    // top card" with no number is the common shape, and the executor defaults
    // to 1. No combination is rejected — `linkToSource` and `bindAll` are two
    // independent ways for a later Op to name the exiled set and a script may
    // use either, both, or neither.
    exileTopOfLibrary: {
        required: { player: isPlayerRef },
        optional: {
            count: isEffectValue,
            linkToSource: isBoolean,
            bindAll: bindingDeclaration("picks"),
            // CR 406.3 (issue #7295) — exile face down, known to `player`.
            faceDown: isBoolean,
            // CR 406.3 — who may look at the face-down cards (default
            // `player`), or `"nobody"`.
            knownTo: (value) => value === "nobody" || isPlayerRef(value),
        },
    },
    // CR 701.20a + CR 400.7 — reveal the top `count` card(s) of a library and
    // route each by what it IS (deterministic; no choice, never suspends).
    // Nadu, Winged Wisdom. `player` names whose library; `routes` is the
    // ordered first-match-wins `{ filter, to }` list; `fallback` is the
    // Oracle text's "Otherwise, …" destination and is therefore REQUIRED —
    // a script with no fallback would silently strand a non-matching card;
    // `"stay"` says so explicitly when the text has no otherwise-clause.
    // `count` (optional, default 1) is how many top cards are revealed.
    revealTopAndRoute: {
        required: {
            player: isPlayerRef,
            routes: isRevealRouteList,
            fallback: isRevealRouteFallback,
        },
        optional: {
            count: isEffectValue,
        },
    },
    // CR 701.20a + CR 400.7 (issue #2707) — reveal from the top of a library
    // UNTIL a card matching `filter` is revealed; that card goes to `match`,
    // every other revealed card to `rest` (Oath of Druids). Deterministic; no
    // choice, never suspends. `filter` is REQUIRED — a filter-less "reveal
    // until" has no stop condition and would reveal the whole library, which
    // is `mill`'s job, not this Op's. Both destinations are REQUIRED: an
    // absent `rest` would silently strand the revealed prefix in the library
    // (the same reason `revealTopAndRoute.fallback` is required), and an
    // absent `match` has no sane default — "onto the battlefield" (Oath) and
    // "into your hand" (Weatherlight) are equally printed.
    revealUntilMatch: {
        required: {
            player: isPlayerRef,
            filter: isCardFilter,
            match: isRevealRouteDestination,
            rest: isRevealUntilRestDestination,
        },
        // Issue #2608 — the matching card's id, a PICKS binding whatever
        // `match` is (an id names the card in any zone; a snapshot's kind
        // would vary with the destination).
        // Issue #10561 — `matchCount` ("until you reveal TWO land cards") and
        // `tapped` ("put those land cards onto the battlefield tapped").
        optional: {
            bind: bindingDeclaration("picks"),
            matchCount: isPositiveInt,
            // "until you exile cards with total mana value 4 or greater": the
            // other stop condition, so never beside `matchCount`.
            matchTotalManaValue: isPositiveInt,
            tapped: isBoolean,
            attacking: isBoolean,
        },
        check: (entry) => {
            const errors: string[] =
                entry.match === "battlefield"
                    ? []
                    : (["tapped", "attacking"] as const)
                          .filter((field) => field in entry)
                          .map(
                              (field) =>
                                  `field "${field}" is only valid with match: "battlefield"`
                          );
            if ("matchTotalManaValue" in entry && "matchCount" in entry) {
                errors.push(
                    'field "matchTotalManaValue" is not valid with "matchCount"'
                );
            }
            return errors;
        },
    },
    // CR 701.44 (issue #2376) — the Explore keyword action. ONE field: the
    // exploring permanent (`target`), an object selector like `counters`'
    // — an announced slot (the Map token's "target creature you control"),
    // `$source`, or a forEach `$each`. Everything else about the process is
    // fixed by the rule itself (top card, its controller's library, one
    // +1/+1 counter, a graveyard-or-top choice), so there is nothing else to
    // parameterise: no `player` (CR 701.44a reads the controller OFF the
    // permanent), no `count`, no `destination`.
    explore: {
        required: {
            target: isObjectSelector,
        },
    },
    // CR 401.4 (issue #984, extended #1101, `keepTo` #2070) — look at the top
    // `look` cards, put `take` (default 1) to `keepTo` (hand, or the library
    // top — Thassa's Oracle), the rest to `destination` (library bottom by
    // default, graveyard — Reviving Vapors — when set). Suspends on a
    // `look-distribute` choice over the looked-at ids. `player` names whose
    // library; `look` is how many top cards to look at; `take` (optional,
    // default 1) is how many to keep; `prompt` is an optional choice header.
    // `bind` (issue #1101) snapshot-binds the FIRST kept card for a later
    // Op's `manaValue`-of read (Reviving Vapors' "gain life equal to that
    // card's mana value").
    lookDistribute: {
        required: {
            player: isPlayerRef,
            look: isEffectValue,
            // Issue #2070 — REQUIRED, no default: a rename that let `keepTo`
            // stay optional would resurrect the old hard-coded "always hand"
            // behaviour as a silent default the moment a second destination
            // existed.
            keepTo: isLookDistributeKeepTo,
        },
        // `filter` restricts the keep-eligible subset (Narset's "noncreature,
        // nonland card"); `optional` makes the keep a "may" (min 0);
        // `destination` is where the un-kept cards go
        // (`library-bottom` default / `graveyard` — mirrors `scryReorder` —
        // or `exile` with `counters`, Karn's +1); `chooser`
        // names who picks when it isn't the library owner;
        // `randomBottom` bottoms the rest unordered + unknown
        // (meaningless for a graveyard/exile destination); `bind` names the
        // kept-card snapshot binding.
        optional: {
            take: isEffectValue,
            prompt: isNonEmptyString,
            filter: isCardFilter,
            optional: isBoolean,
            destination: isLookDistributeDestination,
            // issue #1570 — counter(s) stamped on the un-kept cards, valid only
            // with `destination: "exile"` (enforced in `check` below).
            counters: isCountersMap,
            chooser: isPlayerRef,
            randomBottom: isBoolean,
            bind: bindingDeclaration("snapshot"),
            // CR 701.20a — public reveal of the looked-at window ("window") or
            // only the kept cards ("kept"); omit for a private look (CR 401.4).
            reveal: isRevealScope,
            // CR 110.5b — the battlefield keep enters tapped.
            tapped: isBoolean,
            // CR 608.2c — "If you don't, put a card from among them into
            // your hand": the fallback keep over the same window.
            otherwise: isLookDistributeOtherwise,
        },
        check: (entry) => {
            const errors: string[] = [];
            if ("counters" in entry && entry.destination !== "exile") {
                errors.push(
                    'field "counters" is only valid with destination: "exile" (issue #1570)'
                );
            }
            if ("tapped" in entry && entry.keepTo !== "battlefield") {
                errors.push(
                    'field "tapped" is only valid with keepTo: "battlefield"'
                );
            }
            if ("otherwise" in entry) {
                if (entry.optional !== true) {
                    errors.push(
                        'field "otherwise" needs optional: true (a mandatory keep never reaches it)'
                    );
                }
                if ("bind" in entry || "reveal" in entry) {
                    errors.push(
                        'field "otherwise" cannot be combined with "bind" or "reveal"'
                    );
                }
            }
            return errors;
        },
    },
    // CR 702.75a (issue #783) — HIDEAWAY: look at the top `look` cards, exile
    // exactly ONE face down (linked to the source, CR 607), bottom the rest in a
    // random order. `lookDistribute`'s vocabulary minus every choice the keyword does
    // not offer: no `take` (always exactly one), no `filter` (any of the looked-at
    // cards is eligible), no `optional` (not a "may"), no `destination` (always
    // the library bottom), no `randomBottom` (always random), no `reveal` (the
    // look is private and the exile is face down), no `bind` (nothing later in
    // the same script reads the exiled card — the CR 607 link does, from a
    // DIFFERENT ability's resolution).
    hideaway: {
        required: {
            player: isPlayerRef,
            look: isEffectValue,
        },
        optional: {
            prompt: isNonEmptyString,
        },
    },
    // CR 701.62a (issue #2072) — MANIFEST DREAD: look at the top two cards,
    // manifest one, the rest to the graveyard. Every count is the rule's own
    // constant (two looked at, exactly one manifested, the rest binned), so the
    // only field is WHO manifests. No `bind`: no shipped script reads the
    // manifested permanent back.
    // CR 701.54 — the Ring tempts `player`. Every step is the rule's own, so
    // the only field is WHO is tempted.
    ringTempts: {
        required: {
            player: isPlayerRef,
        },
        optional: {
            prompt: isNonEmptyString,
        },
    },
    manifestDread: {
        required: {
            player: isPlayerRef,
        },
        optional: {
            prompt: isNonEmptyString,
        },
    },
    // CR 701.58a (issue #11962) — CLOAK the top card of `player`'s library.
    // ONE card (CR 701.58e cloaks several one at a time — the Op repeated);
    // `bind` snapshots the cloaked permanent for a follow-up Op.
    cloak: {
        required: {
            player: isPlayerRef,
        },
        optional: {
            bind: bindingDeclaration("snapshot"),
        },
    },
    // CR 701.20a + CR 401.4 (issue #1364) — reveal a fixed top-N window once,
    // keep at most ONE card per category out of that shared window, bottom the
    // rest. Atraxa, Grand Unifier. `categories` is a non-empty ordered list of
    // `{ label, filter }` pairs (the label is what the picker shows); the rest
    // of the vocabulary is `lookDistribute`'s, with identical semantics.
    revealAndCategorize: {
        required: {
            player: isPlayerRef,
            look: isEffectValue,
            categories: isPickCategoryList,
        },
        optional: {
            optional: isBoolean,
            destination: isLibraryDestination,
            randomBottom: isBoolean,
            reveal: isRevealScope,
            prompt: isNonEmptyString,
            // Portent of Calamity — the kept cards go to exile, and a PICKS
            // binding names them for the clauses that follow.
            keepTo: isCategorizedKeepTo,
            bind: bindingDeclaration("picks"),
        },
    },
    // CR 601.2b / 701.9 (issue #1945) — per-category choice from an
    // ALREADY-VISIBLE set (the chooser's own hand or battlefield). `categories`
    // is the same non-empty `{ label, filter }` list `revealAndCategorize`
    // uses; `onPicked`/`sweep` decide what happens to the picked/unpicked
    // halves, since (unlike that Op) there is no fixed kept→hand/rest→bottom
    // polarity here. `check` enforces the zone/verb pairings: a `discard`
    // sweep (CR 701.9) only makes sense when the domain IS the hand, a
    // `sacrifice` sweep (CR 701.21a) only when it IS the battlefield, and
    // `onPicked: "returnToHand"` (CR 400.7)
    // only makes sense when the domain IS the battlefield (a hand card is
    // already in hand — "returning" it would be a no-op the grammar should
    // never even express).
    chooseCategorized: {
        required: {
            player: isPlayerRef,
            zone: isChooseCategorizedZone,
            categories: isPickCategoryList,
            onPicked: isChooseCategorizedOnPicked,
        },
        optional: {
            optional: isBoolean,
            sweep: isChooseCategorizedSweep,
            prompt: isNonEmptyString,
        },
        check: (entry) => {
            const errors: string[] = [];
            // The sweep action is fixed by the zone: a hand card is
            // discarded (CR 701.9), a permanent is sacrificed (CR 701.21a,
            // issue #3712). Crossing them is a verb the zone cannot take.
            const sweepAction = (
                entry.sweep as { action?: unknown } | undefined
            )?.action;
            if (sweepAction === "discard" && entry.zone !== "hand") {
                errors.push('sweep action "discard" requires zone: "hand"');
            }
            if (sweepAction === "sacrifice" && entry.zone !== "battlefield") {
                errors.push(
                    'sweep action "sacrifice" requires zone: "battlefield"'
                );
            }
            if (
                entry.onPicked === "returnToHand" &&
                entry.zone !== "battlefield"
            ) {
                errors.push(
                    'onPicked: "returnToHand" requires zone: "battlefield"'
                );
            }
            return errors;
        },
    },
    // CR 401.4 (issue #1046) — put N cards from a hand on top of a library,
    // in the player's chosen order, through the suspending
    // `choose-hand-card` choice + `moveHandCardToLibraryTop` primitive pair.
    // `player` names whose hand/library; `count` is how many cards to put
    // back (clamped to hand size). `prompt` is an optional choice header. No
    // `bind` — the pick is consumed internally, not by a later Op.
    putBack: {
        required: {
            player: isPlayerRef,
            count: isEffectValue,
        },
        optional: { prompt: isNonEmptyString },
    },
    // CR 615 (issue #845) — establish a damage-prevention shield. `mode`
    // discriminates the three folded prevention primitives, each with its own
    // required fields (enforced by `check`): `"next-n"` needs `to` (a damage
    // recipient — permanent/player) + `amount` + `duration`; `"all-combat"` is
    // field-free (a turn-scoped global Fog); `"combat-to-and-by"` needs
    // `target` (a permanent) + `duration`. Fields belonging to another mode are
    // rejected (the grammar is frozen, ADR 0045).
    preventDamage: {
        required: { mode: isPreventDamageMode },
        optional: {
            to: isDamageRecipient,
            amount: isEffectValue,
            target: isObjectSelector,
            duration: isDurationSpec,
            // Source-scoped modes (issue #1955).
            source: isObjectSelector,
            // One field, TWO closed shapes: the source-scoped match
            // (`"all-from-matching"`, issue #1955) and the recipient-scoped
            // one (`"all-to-matching"`, CR 615.1a, issue #3810). The flat
            // field map cannot tell them apart, so this predicate admits
            // either and `check` below pins the RIGHT one to its mode — a
            // `controller` arm on a source shield would otherwise validate
            // and then match nothing at all on the damage path.
            match: (value: unknown) =>
                isSourceShieldMatch(value) || isRecipientShieldMatch(value),
            combatOnly: isBoolean,
            // Divided recipient-scoped mode (issue #1955); `total` mirrors the
            // card's `divideAsChosen.total` vocabulary exactly.
            total: isDivideTotal,
            // CR 603.7b — the delayed trigger a chosen-source shield creates
            // with itself ("whenever damage … is prevented this way this
            // turn"); its body is walked by the nested-script passes.
            whenPrevented: isWhenPreventedTrigger,
            // CR 615.5 — the `"next-from-source"` shield's additional effect.
            then: isPreventionRiderSpec,
        },
        check: (entry) => {
            const errors: string[] = [];
            const has = (k: string) => k in entry;
            const requireFields = (
                fields: string[],
                allowed: string[] = []
            ) => {
                for (let i = 0; i < fields.length; i++) {
                    const f = fields[i];
                    if (!has(f)) {
                        errors.push(
                            `mode "${String(entry.mode)}" requires field "${f}"`
                        );
                    }
                }
                const fList = [
                    "to",
                    "amount",
                    "target",
                    "duration",
                    "source",
                    "match",
                    "combatOnly",
                    "total",
                    "whenPrevented",
                    "then",
                ];
                for (let i = 0; i < fList.length; i++) {
                    const f = fList[i];
                    if (!fields.includes(f) && !allowed.includes(f) && has(f)) {
                        errors.push(
                            `field "${f}" is not valid with mode "${String(entry.mode)}"`
                        );
                    }
                }
            };
            if (entry.mode === "next-n") {
                requireFields(["to", "amount", "duration"]);
            } else if (entry.mode === "all-combat") {
                requireFields([]);
            } else if (entry.mode === "combat-to-and-by") {
                requireFields(["target", "duration"]);
            } else if (entry.mode === "all-from-source") {
                requireFields(["source"], ["combatOnly", "to"]);
                // issue #5410 — a source shield's recipient is a PLAYER only
                // ("dealt to you"); a permanent `to` would validate under the
                // shared `isDamageRecipient` and then match nothing.
                if (has("to") && !isPlayerRecipient(entry.to)) {
                    errors.push(
                        'mode "all-from-source" takes `to: { player }` only'
                    );
                }
            } else if (entry.mode === "all-from-chosen-source") {
                // CR 609.7a — the source is a bare picks ref (a `pick-source`
                // choice's binding; its family is checked by the ordered ref
                // pass).
                requireFields(
                    ["source"],
                    ["combatOnly", "to", "whenPrevented"]
                );
                if (has("source") && !isBarePicksRef(entry.source)) {
                    errors.push(
                        'mode "all-from-chosen-source" takes `source: { ref }` naming a pick-source choice\'s picks binding'
                    );
                }
                if (has("to") && !isPlayerRecipient(entry.to)) {
                    errors.push(
                        'mode "all-from-chosen-source" takes `to: { player }` only'
                    );
                }
                // CR 615.1a — the prevented amount is read where the
                // recipient-keyed shields are, so a shield that reports its
                // preventions must name its recipient player.
                if (has("whenPrevented") && !has("to")) {
                    errors.push(
                        "`whenPrevented` requires `to: { player }` (the shield reports what it prevents to that player)"
                    );
                }
            } else if (entry.mode === "all-from-matching") {
                requireFields(["match"], ["combatOnly"]);
                if (has("match") && !isSourceShieldMatch(entry.match)) {
                    errors.push(
                        'mode "all-from-matching" takes a SOURCE match ' +
                            "({ colors?, cardType? })"
                    );
                }
            } else if (entry.mode === "all-to-matching") {
                requireFields(["match"], ["combatOnly"]);
                if (has("match") && !isRecipientShieldMatch(entry.match)) {
                    errors.push(
                        'mode "all-to-matching" takes a RECIPIENT match ' +
                            "({ controller?, cardType?, sourceColors? })"
                    );
                }
            } else if (entry.mode === "next-n-divided") {
                requireFields(["total", "duration"]);
            } else if (entry.mode === "next-from-source") {
                // CR 609.7a / 615.1a (issue #5601) — the chosen source is a
                // bare picks ref (a `pick-source` choice's binding; its family
                // is checked by the ordered ref pass), the recipient a PLAYER;
                // `match` is the CR 609.7b recheck, a SOURCE match.
                requireFields(["source", "to", "duration"], ["match", "then"]);
                if (has("match") && !isSourceShieldMatch(entry.match)) {
                    errors.push(
                        'mode "next-from-source" takes a SOURCE match ' +
                            "({ colors?, cardType? })"
                    );
                }
                if (has("source") && !isBarePicksRef(entry.source)) {
                    errors.push(
                        'mode "next-from-source" takes `source: { ref }` naming a pick-source choice\'s picks binding'
                    );
                }
                if (has("to") && !isPlayerRecipient(entry.to)) {
                    errors.push(
                        'mode "next-from-source" takes `to: { player }` only'
                    );
                }
            }
            return errors;
        },
    },
    /** CR 614.9 (issue #3810) — the recipient-keyed redirection shield. Both
     *  ends are damage RECIPIENTS, so they take the `dealDamage.to`
     *  vocabulary minus its attack-target arm: an announced slot, `$source`, a
     *  `forEach` `$each`, or a relative player. `amount` is the points budget
     *  and `duration` the shield's expiry. */
    redirectDamage: {
        required: {
            from: isRedirectEnd,
            to: isRedirectEnd,
            amount: isEffectValue,
            duration: isDurationSpec,
        },
    },
    // CR 701.20a (issue #920, #682, #945) — reveal to every player. Two
    // mutually-exclusive shapes, exactly one of `zone` / `cards`:
    //  - `zone: "hand"` — reveal `player`'s whole hand (Thoughtseize/Duress).
    //  - `cards: <bare picks ref>` — reveal the SPECIFIC card(s) a preceding
    //    search-library `choice` bound (issue #945, the "search …, reveal it,
    //    put it into your hand" tutor clause). A single library-top
    //    reveal-to-hand (Dark Confidant, Caustic Bronco) is
    //    `digMatchingToHand`, not this Op.
    reveal: {
        required: { player: isPlayerRef },
        optional: {
            // issue #3808 — `"library"` is the WHOLE-LIBRARY reveal
            // (CR 701.20a, Guided Passage). CR 400.2 keeps the zone hidden;
            // this only stamps knowledge, which the trailing shuffle clears.
            zone: (v) => v === "hand" || v === "library",
            // issue #4550 — "reveal a card at random from your hand".
            random: (v) => v === true,
            // CR 701.20a — the top N cards of the library alone.
            count: (v) => typeof v === "number" && Number.isInteger(v) && v > 0,
            cards: isBarePicksRef,
            bind: bindingDeclaration("picks"),
        },
        check: (entry) => {
            if ("count" in entry && entry.zone !== "library")
                return ['"count" is valid only with zone: "library"'];
            const hasZone = "zone" in entry;
            const hasCards = "cards" in entry;
            if (hasZone === hasCards) {
                return ['exactly one of "zone" or "cards" is required'];
            }
            // The picks binding names the set the reveal made public, so it
            // only means anything on the shape that reveals a whole hidden
            // zone whose members no earlier binding already named. A hand
            // reveal has no consumer for it today and a `cards` reveal was
            // handed its ids by the binding it would shadow.
            if ("random" in entry) {
                if (entry.zone !== "hand" || !("bind" in entry))
                    return [
                        '"random" is valid only with zone: "hand" and a "bind" naming the revealed card',
                    ];
                return [];
            }
            if ("bind" in entry && entry.zone !== "library") {
                return [
                    '"bind" is valid only with zone: "library" — it names the set the whole-library reveal (CR 701.20a) just made public',
                ];
            }
            return [];
        },
    },
    // CR 400.11b + CR 701.20a — "You may reveal a <filter> card you own from
    // outside the game and put it into your hand." `filter` is matched against
    // the hidden-card shape `getOutsideGameCards` reads from the registry, so
    // it takes the default `isCardFilter` (no live-state / ability fields — an
    // outside-the-game card has neither).
    bringFromOutsideGame: {
        required: { player: isPlayerRef, prompt: isNonEmptyString },
        optional: { filter: isCardFilter },
    },
    // CR 400.2 look (Urza's Bauble) — private "look at a card at random in
    // `player`'s hand". `looker` (optional) names the private looker; defaults
    // to the resolving controller (CR 113.7).
    lookRandomHand: {
        required: { player: isPlayerRef },
        optional: { looker: isPlayerRef },
    },
    // CR 400.2 look (issue #2383, Elite Spellbinder) — private "look at
    // `player`'s WHOLE hand". `looker` (optional) names the private looker;
    // defaults to the resolving controller (CR 113.7). Same field shape as
    // `lookRandomHand` above — the two differ only in how much of the hand the
    // look covers.
    lookHand: {
        required: { player: isPlayerRef },
        optional: { looker: isPlayerRef },
    },
    // CR 608.2 / 101.4 — mid-resolution choice through the
    // existing Pending Choice pipeline. `bind` is REQUIRED: a choice whose
    // picks nothing consumes is meaningless. `filter` is valid with any zone:
    // "battlefield" (the submit validator applies it directly to public
    // permanents), "library" / "hand" (issue #677 — hidden-to-the-opponent
    // zones, so the interpreter precomputes an explicit `candidateIds`
    // allow-list from the filter instead), or "graveyard" (issue #680 —
    // `choiceCandidates`'s graveyard branch now precomputes the same
    // allow-list from the filter, e.g. Titania's "a LAND card", Exhume's "a
    // CREATURE card" — a graveyard is a public zone, so no filter at all
    // admits every card, CR 400.7). `zoneOwnerId` names the zone
    // owner when it differs from the chooser (`player`) — "target player
    // reveals their hand, YOU choose a card from it", Thoughtseize/Duress.
    choice: {
        required: {
            kind: isEffectChoiceKind,
            player: isPlayerRef,
            zone: isChoiceZone,
            count: isChoiceCount,
            prompt: isNonEmptyString,
            bind: bindingDeclaration("picks"),
        },
        // `id` (issue #1282) — an optional author-supplied stable choiceId,
        // overriding `bind` as the `PendingChoice.choiceId` a migrated card
        // needs to reproduce its `resolve()`-era literal id (e.g.
        // "bazaar-discard"). Any non-empty string — unlike `bind` it is
        // NEVER read back via `{ ref }`, so it isn't constrained to the
        // `$`-prefixed binding-name grammar.
        // `candidates` (Barrin's Spite) narrows the pick to already-known
        // battlefield objects — the announced targets — so "choose one of
        // THEM" is a click on a card instead of a list of sentences.
        // `bindOther` snapshots the single unpicked candidate ("the other"),
        // which no announced slot can name because which slot it is depends on
        // the choice.
        optional: {
            // `filter`'s shape can't see the sibling `zone` field here (each
            // field validator only sees its own value) — permissive at the
            // field level, gated below in `check` instead, mirroring the
            // `candidates` ⇒ battlefield rule right below.
            filter: (v) =>
                isCardFilter(v, {
                    allowHasAbility: true,
                    allowLiveState: true,
                    allowControlledSinceTurnStart: true,
                    allowExcludeSource: true,
                }),
            zoneOwnerId: isPlayerRef,
            // Every player's battlefield ("untap up to two lands"). `true`
            // only: `false` would be a second spelling of the default.
            allControllers: (v) => v === true,
            id: isNonEmptyString,
            candidates: (v) =>
                Array.isArray(v) && v.length > 0 && v.every(isObjectSelector),
            bindOther: bindingDeclaration("snapshot"),
            superlative: isChoiceSuperlative,
            // issue #3808 — CATEGORISED selection over a whole library. Same
            // `{ label, filter }` list `revealAndCategorize` /
            // `chooseCategorized` carry, same bipartite legality module;
            // which zones and kinds may carry it is gated in `check` below
            // (a field validator cannot see its siblings).
            categories: isPickCategoryList,
            // CR 701.23a (issue #6475) — a pairwise-DISTINCT search pick
            // ("up to four cards with different names / powers"). Which kind
            // and zone may carry it is gated in `check` below.
            distinctBy: (v) => v === "name" || v === "power",
            // CR 202.3 — a cap on the picks' TOTAL mana value ("with total
            // mana value 4 or less"). Which zone may carry it is gated in
            // `check` below.
            maxTotalManaValue: isPositiveInt,
        },
        check: (entry) => {
            const errors: string[] = [];
            // CR 202.3 — the cap prices cards every surface can see: the
            // graveyard is public (CR 400.2), the one zone a capped pick is
            // printed over.
            if (
                entry.maxTotalManaValue !== undefined &&
                entry.zone !== "graveyard"
            ) {
                errors.push(
                    '"maxTotalManaValue" is valid only with zone: "graveyard" (CR 202.3)'
                );
            }
            // A cap on a SET is printed on an "up to N" pick: with an exact
            // count, picking an expensive card first could leave no second
            // card that fits. One zone owner's graveyard is the pool priced.
            if (entry.maxTotalManaValue !== undefined) {
                if (!isChoiceCountRange(entry.count as EffectChoiceCount)) {
                    errors.push(
                        '"maxTotalManaValue" needs a { min, max } count range'
                    );
                }
                if (entry.allControllers !== undefined) {
                    errors.push(
                        '"maxTotalManaValue" never pairs with "allControllers"'
                    );
                }
            }
            // CR 701.23a (issue #6475) — a distinct pick describes the SET a
            // hidden-zone SEARCH finds. A revealed set (`choose-library-card`)
            // is not searched, and no card needs `distinctBy` jointly with
            // `categories` (an injective category match), so that pairing is
            // refused rather than given a joint semantics.
            if (entry.distinctBy !== undefined) {
                if (
                    entry.zone !== "library" ||
                    entry.kind !== "search-library"
                ) {
                    errors.push(
                        '"distinctBy" is valid only with zone: "library" and kind "search-library" (CR 701.23a)'
                    );
                }
                if (
                    entry.categories !== undefined ||
                    entry.superlative !== undefined ||
                    entry.allControllers !== undefined
                ) {
                    errors.push(
                        '"distinctBy" never pairs with "categories", "superlative" or "allControllers"'
                    );
                }
            }
            // CR 701.23a / 701.20a (issue #3808) — a categorised pick is a
            // LIBRARY capability: the two kinds that reach a whole library
            // and nothing else. `search-library` is the CR 701.23a search
            // (the chooser looks at every card); `choose-library-card` is the
            // CR 701.20a revealed set. A hand or battlefield categorisation
            // is `chooseCategorized`'s job — it owns the COVER rule those
            // domains need, and admitting it here would silently give it the
            // injective one. A graveyard/exile categorisation has no shipped
            // card and no rule chosen for it, so it is refused rather than
            // defaulted.
            if (entry.categories !== undefined) {
                if (
                    entry.zone !== "library" ||
                    (entry.kind !== "search-library" &&
                        entry.kind !== "choose-library-card")
                ) {
                    errors.push(
                        '"categories" is valid only with zone: "library" and kind ' +
                            // CR 701.23a — Search.
                            '"search-library" (CR 701.23a) or ' +
                            // CR 701.20a — Reveal.
                            '"choose-library-card" (CR 701.20a) — ' +
                            "a hand/battlefield categorized pick is the chooseCategorized Op, which applies the COVER rule instead"
                    );
                }
                // Both rank or widen a battlefield pool; a categorised
                // library pick is neither, so a pairing is two answers to
                // "chosen from WHAT" and is refused rather than ordered.
                if (
                    entry.superlative !== undefined ||
                    entry.allControllers !== undefined
                ) {
                    errors.push(
                        '"categories" never pairs with "superlative" or "allControllers" — both are battlefield-pool constructs'
                    );
                }
            }
            // CR 608.2h — the superlative ranks the zone owner's OWN
            // battlefield pool. `candidates` names its set some other way and
            // `allControllers` widens it past the owner, so either pairing is
            // two answers to "the greatest among WHAT" — refused, never
            // resolved by picking one. A hidden-zone card has no layer-computed
            // stat to rank.
            // A malformed value already failed its field check, but `check` still
            // runs after it — read nothing off it until the shape is proven.
            if (isChoiceSuperlative(entry.superlative)) {
                if (
                    entry.zone !== "battlefield" ||
                    entry.candidates !== undefined ||
                    entry.allControllers !== undefined
                ) {
                    errors.push(
                        '"superlative" is valid only with zone: "battlefield", and never together with "candidates" or "allControllers"'
                    );
                }
                // "a creature with the greatest power" names ONE permanent; a
                // count of two would mean "two of the tied set", an encoding
                // nobody defined (the grammar refuses the counted form too).
                if (entry.count !== 1) {
                    errors.push(
                        '"superlative" selects ONE permanent — its "count" must be exactly 1'
                    );
                }
                const stat = (entry.superlative as { stat?: unknown }).stat;
                if (stat === "power" && !filterIsCreatureOnly(entry.filter)) {
                    errors.push(
                        '"superlative" by power requires filter: { type: "Creature" } — a permanent with no power cannot be ranked (CR 208.3)'
                    );
                }
            }
            // `allControllers` widens a BATTLEFIELD pick to every player's
            // permanents. `zoneOwnerId` and `candidates` each already say whose
            // objects are in play, so pairing either with it is two answers to
            // one question; a hidden zone has no "every player's" reading at
            // all (the submit validator's pool is battlefield-only).
            if (
                entry.allControllers !== undefined &&
                (entry.zone !== "battlefield" ||
                    entry.zoneOwnerId !== undefined ||
                    entry.candidates !== undefined)
            ) {
                errors.push(
                    '"allControllers" is valid only with zone: "battlefield", and never together with "zoneOwnerId" or "candidates"'
                );
            }
            // Only a pick whose consumer may act on ANY player's permanent.
            // A sacrifice is never one: a player can't sacrifice a permanent
            // they don't control (CR 701.21a), and `ctx.sacrifice` does not
            // re-check the controller, so the widening would fail open there.
            if (
                entry.allControllers !== undefined &&
                entry.kind !== "choose-permanents"
            ) {
                errors.push(
                    '"allControllers" is valid only with kind: "choose-permanents" — a sacrifice pick may never reach a permanent its chooser does not control (CR 701.21a)'
                );
            }
            // Value checks, not `in`: an explicitly-`undefined` optional key is
            // the same as an absent one everywhere else in the grammar.
            // CR 400.2 / 701.20a (issue #3205) — `candidates` names objects
            // ahead of the pick, which for a hidden or unordered zone is
            // normally impossible. ONE shape is the principled exception, and
            // it is the reveal: a card that was SHOWN to all players
            // ("it remains revealed for as long as necessary to complete the
            // parts of the effect that card is relevant to") HAS been named
            // publicly, and a foreign chooser can only choose because they can
            // see it. That shape is `zone: "library"` with
            // `kind: "choose-library-card"`, whose candidates the script-level
            // walk additionally forces to be bindings an earlier Op both BOUND
            // and REVEALED (see `checkRevealedCandidates`) — the reveal is what
            // makes the set public, so nothing here may be taken on trust.
            const revealedLibraryPick =
                entry.zone === "library" &&
                entry.kind === "choose-library-card";
            // CR 400.2 (issue #2600) — the OTHER principled exception, and a
            // simpler one: a graveyard and an exile zone are PUBLIC, so their
            // contents are already known to every player and nothing has to be
            // revealed to name a subset ahead of the pick. What the binding
            // adds is WHICH subset — "mill three cards … a land card from
            // among THEM" is a pick the whole-zone filter cannot express,
            // because the zone also holds cards milled five turns ago. The
            // script-level walk further down forces every entry
            // to be a picks binding an EARLIER Op declared, which is what makes
            // "them" mean the set this script itself created.
            const publicZonePick =
                entry.zone === "graveyard" || entry.zone === "exile";
            if (
                entry.candidates !== undefined &&
                entry.zone !== "battlefield" &&
                !revealedLibraryPick &&
                !publicZonePick
            ) {
                errors.push(
                    '"candidates" is valid only with zone: "battlefield", with zone: "library" + kind: "choose-library-card" (a REVEALED set, CR 701.20a), or with a PUBLIC zone — "graveyard"/"exile" (CR 400.2) — sourced from an earlier picks binding; a hand is hidden and unordered, so nothing in it can be named ahead of the pick'
                );
            }
            // The converse: the new kind exists ONLY to pick from a revealed
            // set, so it is meaningless without one. Without this a
            // `choose-library-card` with no `candidates` would raise a pick
            // over the WHOLE library and the projection would expose it — the
            // exact leak this kind was introduced to avoid.
            if (
                entry.kind === "choose-library-card" &&
                (entry.zone !== "library" || entry.candidates === undefined)
            ) {
                errors.push(
                    'kind: "choose-library-card" requires zone: "library" and a "candidates" set — it picks from REVEALED cards (CR 701.20a), never from the library at large (use kind: "search-library" for a search)'
                );
            }
            // `hasAbility` (issue #1097) is honest only for `zone:
            // "battlefield"` — the interpreter reads it via the LIVE
            // `toPermanentFilter` path there, but falls back to
            // `matchesCardFilter` for hand/library/graveyard/exile, which has
            // no ability data for a hidden-zone card at all (would fail OPEN
            // — validate but match every card at runtime).
            if (
                entry.zone !== "battlefield" &&
                filterUsesHasAbility(entry.filter)
            ) {
                errors.push(
                    '"filter.hasAbility" / "filter.excludeAbility" are valid only with zone: "battlefield" — a hand/library/graveyard/exile card carries no ability data to match against'
                );
            }
            // `isAttacking` (issue #1097) — the `hasAbility` rule right above,
            // applied to combat role instead of keywords: a hand/library/
            // graveyard/exile card has no combat role at all.
            if (
                entry.zone !== "battlefield" &&
                filterUsesLiveState(entry.filter)
            ) {
                errors.push(
                    '"filter.isAttacking" / "filter.tapped" / "filter.saddled" / "filter.warped" / "filter.powerAtLeast" are valid only with zone: "battlefield" — a hand/library/graveyard/exile card carries no combat role, tapped status, saddled designation, warp marker or effective power to match against'
                );
            }
            // `controlledSinceTurnStart` — the `hasAbility`/`isAttacking` rule
            // again, applied to control continuity: a card in a hidden zone has
            // no controller at all (CR 108.4).
            if (
                entry.zone !== "battlefield" &&
                filterUsesControlledSinceTurnStart(entry.filter)
            ) {
                errors.push(
                    '"filter.controlledSinceTurnStart" is valid only with zone: "battlefield" — a hand/library/graveyard/exile card has no controller to have controlled it'
                );
            }
            // `excludeSource` (issue #2373, Gut, True Soul Zealot) — the same
            // battlefield-only rule again: a hidden-zone card has no
            // source-identity to compare against.
            if (
                entry.zone !== "battlefield" &&
                filterUsesExcludeSource(entry.filter)
            ) {
                errors.push(
                    '"filter.excludeSource" is valid only with zone: "battlefield" — a hand/library/graveyard/exile card has no source-identity to compare against'
                );
            }
            // `manaCostEquals` (issue #1898 finding 3) is the INVERSE of
            // `hasAbility`/`isAttacking` right above: honest ONLY for a
            // hidden-zone `zone` (hand/library/graveyard/exile), NOT for
            // "battlefield" — `toPermanentFilter` has no mapping for it, so a
            // battlefield `choice` would validate cleanly and then match
            // EVERY permanent at runtime (fail OPEN).
            if (
                entry.zone === "battlefield" &&
                filterUsesManaCostEquals(entry.filter)
            ) {
                errors.push(
                    '"filter.manaCostEquals" / "filter.hasFlashback" / "filter.hasCounter" / "filter.castFaceType" is not valid with zone: "battlefield" — a live permanent has no printed-cost, flashback, counter or cast-face slot in the battlefield matcher (toPermanentFilter); use a hand/library/graveyard/exile zone instead'
                );
            }
            if (
                entry.bindOther !== undefined &&
                entry.candidates === undefined
            ) {
                errors.push(
                    '"bindOther" requires "candidates" — there is no candidate set to take the complement of'
                );
            }
            // `bindOther` snapshots the unpicked candidate as a PERMANENT
            // (`bindSnapshot { type: "permanent" }`), which was safe while
            // `candidates` implied `zone: "battlefield"`. The revealed-library
            // exception (issue #3205) broke that implication: an unpicked
            // LIBRARY card is not a permanent, and snapshotting one would hand
            // every object-acting Op downstream a fabricated permanent. Keep
            // the field where its own semantics hold.
            if (entry.bindOther !== undefined && entry.zone !== "battlefield") {
                errors.push(
                    '"bindOther" is valid only with zone: "battlefield" — it snapshots the unpicked candidate as a permanent, which a card in a hidden or unordered zone is not'
                );
            }
            errors.push(...sourcePickErrors(entry));
            errors.push(...handOrGraveyardPickErrors(entry));
            return errors;
        },
    },
    // CR 701.9 (issue #805) — discard the cards a `choice` Op picked, OR
    // (issue #1279, `cards` omitted) the bulk whole-hand shape — every card
    // currently in `player`'s hand.
    discard: {
        required: { player: isPlayerRef },
        // issue #2713 — the THIRD shape: a `filter` over the player's hand
        // ("discards all cards with that name", Cabal Therapy). Exclusive with
        // `cards`, which is the player-CHOSEN set; the filter shape is the
        // rule-chosen one, and a script carrying both would be saying two
        // different things about the same discard.
        optional: { cards: isBarePicksRef, filter: isCardFilter },
        check: (entry) =>
            "cards" in entry && "filter" in entry
                ? [
                      'fields "cards" and "filter" are mutually exclusive on discard (issue #2713)',
                  ]
                : [],
    },
    // CR 701.6a (issue #806) — counter the target spell. `destination`
    // (issue #683) redirects a COUNTERED SPELL to exile/library-top/hand
    // instead of the CR 701.6a graveyard default.
    counter: {
        // Issue #3206 — EITHER an announced slot (CR 601.2c, Counterspell) or a
        // bare `$event` ref (CR 603.2 — Decree of Silence's trigger announces
        // no target, so there is no slot to name). The ref's FAMILY is checked
        // by the ordered ref pass, which admits only a `stack-object` field
        // here; the schema's job is only to admit the two shapes.
        required: { target: (v) => isTargetRef(v) || isEventRefValue(v) },
        // `bindSource` (issue #2708) is an ordinary object-snapshot binding
        // name — the same `$`-prefixed shape `destroy`/`exile`'s `bind` takes,
        // so every existing `ref` reader consumes it unchanged.
        optional: {
            destination: isCounterDestination,
            bindSource: bindingDeclaration("snapshot"),
            bind: bindingDeclaration("snapshot"),
        },
    },
    // CR 701.6-adjacent (issue #2605) — move the target spell off the stack
    // into a zone of its OWNER's WITHOUT countering it (Reprieve's "return
    // target spell to its owner's hand"). `destination` is REQUIRED: unlike
    // `counter`'s graveyard default there is no zone a non-counter move
    // silently belongs in, so an omitted destination is a rejection, not a
    // default.
    // CR 601.2c — or the `$each` spell snapshot of an open-ended announced
    // set (`forEach { set: "targets", zone: "stack" }`).
    moveSpellFromStack: {
        required: {
            target: (v: unknown) => isTargetRef(v) || isRefValue(v),
            destination: isSpellStackDestination,
        },
    },
    // CR 707.10 — "copy this spell": the one field is who controls the copy.
    copyResolvingSpell: {
        required: {
            player: isPlayerRef,
        },
    },
    // CR 707.10 — copy the announced spell; CR 707.10c's new-targets offer is
    // `newTargets`, and only `true` is a form.
    copySpell: {
        required: {
            target: (v: unknown) => isTargetRef(v) || isEventRefValue(v),
        },
        optional: { newTargets: (v: unknown) => v === true },
    },
    // CR 115.7a — change the target of the target spell. The new target is
    // picked at resolution against the spell's own requirement; `chooseNew`
    // reads "you may choose new targets" instead (CR 115.7d), and only `true`
    // is a form.
    retarget: {
        required: {
            target: isTargetRef,
        },
        optional: { chooseNew: (v: unknown) => v === true },
    },
    // CR 112.2 — the player who gains control of the announced spell.
    gainControlOfSpell: {
        required: {
            target: isTargetRef,
            controller: isPlayerRef,
        },
    },
    // CR 117.3a / 118.4 (issue #806, #680) — optional "you may pay {cost}",
    // or a bare cost-free "you may …" decision when `cost` is omitted (issue
    // #680 — Squee, Goblin Nabob). `bind` is REQUIRED: a may-pay whose
    // boolean outcome nothing reads is meaningless.
    // CR 701.61a — forage: the player performs one of its two halves. `bind`
    // is REQUIRED, the boolean "If you do" / "When you do" read; `optional`
    // is "you may forage". The halves are fixed by the rule, so the Op takes
    // no cost field.
    forage: {
        required: {
            bind: bindingDeclaration("boolean"),
        },
        optional: {
            player: isPlayerRef,
            optional: (v: unknown) => v === true,
        },
    },
    mayPay: {
        required: {
            player: (v: unknown) => v === "any-player" || isPlayerRef(v),
            prompt: isNonEmptyString,
            bind: bindingDeclaration("boolean"),
        },
        // `cost` accepts the static MayPayCost union OR a dynamically-derived
        // mana cost read off a runtime-selected object (issue #1150).
        optional: { cost: isMayPayCostOrDynamic },
    },
    // CR 107.3f (issue #1701) — a variable-amount mana payment the player
    // nominates as the ability resolves. No `cost` field of any kind: the
    // amount IS the answer, bounded server-side by the payer's spendable pool.
    // `bind` is REQUIRED: a payment whose amount nothing reads is meaningless,
    // the same grammar rule `mayPay`'s boolean bind carries.
    payVariableMana: {
        required: {
            player: isPlayerRef,
            prompt: isNonEmptyString,
            bind: bindingDeclaration("number"),
        },
    },
    // CR 107.1c (issue #1421) — a BARE numeric nomination ("choose a number").
    // No cost field of any kind and no `payMana`: the amount is nominated, not
    // paid. `bind` is REQUIRED for the same grammar reason the two siblings
    // carry it — a choice nothing reads back is meaningless. `min` / `max` are
    // optional `EffectValue`s (a bound computed as the ability resolves);
    // omitting both is the open-ended nomination.
    chooseNumber: {
        required: {
            player: isPlayerRef,
            prompt: isNonEmptyString,
            bind: bindingDeclaration("number"),
        },
        optional: {
            min: isNominationBound,
            max: isNominationBound,
        },
        check: (entry) => {
            // A LITERAL inverted range is an authoring slip with a silent
            // runtime shape: `numberChoiceRange` clamps `max` up to `min`, so
            // the prompt would offer exactly one answer and the card would
            // look like it worked. Only literals are checkable here — a
            // computed bound is whatever the board says at resolution time,
            // and the clamp is the honest degenerate answer for it.
            if (
                typeof entry.min === "number" &&
                typeof entry.max === "number" &&
                entry.min > entry.max
            ) {
                return [
                    `"min" (${entry.min}) is greater than "max" (${entry.max}) — the nominal range is empty`,
                ];
            }
            return [];
        },
    },
    // A life bidding (issue #15477): the controller opens with a positive
    // literal bid, the rival and the controller then top it in turns. `bind`
    // is REQUIRED — the boolean "If you win the bidding" read; a bidding whose
    // winner nothing reads is only a life loss. The opening bid stays a
    // literal: no shipped card computes it, and a chosen one ("a bid of any
    // number") is a different shape (`EffectOp` doc comment).
    bidLife: {
        required: {
            rival: isPlayerRef,
            openingBid: isPositiveInt,
            bind: bindingDeclaration("boolean"),
        },
    },
    // if — the `if` structural construct (ADR 0045, issue #806). `predicate`
    // shape is checked here; branch Op validity and predicate binding
    // references are checked by the recursive branch / ordered ref passes.
    if: {
        required: { predicate: isPredicate, then: isOpList },
        optional: { else: isOpList },
    },
    // CR 701.21 (issue #807) — sacrifice the permanents a `choice` Op picked.
    // CR 701.21 — sacrifice a `choice` Op's picks (`permanents`, the "each
    // player sacrifices …" forEach pattern) OR a single announced target /
    // snapshot-bound permanent (`target`, "sacrifice that/this creature" —
    // Kjeldoran Elite Guard, Phantasmal Mount, issue #731). Exactly one form.
    sacrifice: {
        required: {},
        optional: {
            permanents: isBarePicksRef,
            target: isObjectSelector,
            // CR 608.2h — last-known-info snapshot of the sacrificed
            // permanent, same binding family as destroy/exile/moveZone.
            bind: bindingDeclaration("snapshot"),
        },
        check: (entry) => {
            const hasPicks = "permanents" in entry;
            const hasTarget = "target" in entry;
            if (hasPicks === hasTarget) {
                return [
                    'exactly one of "permanents" (a choice Op\'s picks) or "target" (a single permanent) is required',
                ];
            }
            return [];
        },
    },
    // CR 701.21a + CR 608.2b (issue #7206) — sacrifice one announced
    // permanent and return one announced graveyard card together, only when
    // BOTH target slots are still legal. Both fields are announced target
    // slots (`{ target: N }`): the "both targets are still legal" gate is a
    // statement about targets, so a binding/event ref has no meaning here.
    sacrificeAndReturn: {
        required: { sacrificed: isTargetRef, returned: isTargetRef },
        check: (entry) => {
            const a = entry.sacrificed as { target: number };
            const b = entry.returned as { target: number };
            return a.target === b.target
                ? [
                      '"sacrificed" and "returned" must name different target slots',
                  ]
                : [];
        },
    },
    // forEach — the `forEach` structural construct (ADR 0045).
    // The `select` selector shape is checked here; body Op validity, the
    // nesting ban, and `$each` ref references are checked by the recursive
    // schema / ordered ref passes. `simultaneous` names one of the exact
    // selector/body pairings — graveyard batch reanimation (CR 400.7 /
    // 614-batch) or players choices-then-actions (CR 101.4,
    // issue #1872) — checked below.
    forEach: {
        required: { select: isForEachSelector, effects: isOpList },
        optional: {
            simultaneous: isBoolean,
            bindAll: bindingDeclaration("picks"),
        },
        check: (entry) => {
            const errors: string[] = [];
            // CR 608.2c — `bindAll` names a set of PERMANENTS for a later
            // bound-set sweep; no other selector's members are read that way.
            if (
                entry.bindAll !== undefined &&
                (entry.select as { set?: unknown } | undefined)?.set !==
                    "permanents"
            )
                errors.push(
                    'field "bindAll" is only valid over { set: "permanents" } — it names the frozen permanents a later { set: "bound" } acts on'
                );
            if (Array.isArray(entry.effects) && entry.effects.length === 0) {
                errors.push('field "effects" must be a non-empty Op list');
            }
            // `simultaneous` admits only these selector/body pairings, each
            // with its own interpreter path, and nothing else — a set it does
            // not recognise, or a body one Op wider than the pairing allows,
            // is REJECTED rather than quietly falling back to the sequential
            // walk (a silent fallback is how a card ships reading
            // "simultaneously" and behaving sequentially).
            //
            //   graveyard (CR 400.7 / 614-batch) — a single
            //     reanimating `moveZone`, handed WHOLE to the batch primitive.
            //   targets, zone graveyard (CR 601.2c) — the same batch over the
            //     announced graveyard cards ("return up to two target creature
            //     cards from your graveyard to the battlefield").
            //   exiledWithSource (CR 607.2a) — the same batch from exile.
            //   players   (CR 101.4) — `[choice, sacrifice |
            //     discard]`, re-sequenced by the interpreter into
            //     every-choice-then-every-action; a lone
            //     `chooseCategorized` with a `sweep`, split the same way;
            //     or a may-pay-then-damage tree ("unless they pay").
            const select = entry.select as
                | { set?: unknown; zone?: unknown }
                | undefined;
            // CR 607.2a — the linked pile returns as ONE instruction; the
            // per-member walk has no exile-card carrier, so it is refused.
            if (
                select?.set === "exiledWithSource" &&
                entry.simultaneous !== true
            ) {
                errors.push(
                    'forEach over { set: "exiledWithSource" } requires "simultaneous": true (CR 607.2a — the linked pile returns as one instruction)'
                );
            }
            // CR 110.4a — a bound-set `filter` reads EXILE cards, which only
            // the simultaneous exile-return batch carries; the per-member walk
            // snapshots battlefield objects a card filter cannot read.
            if (
                select?.set === "bound" &&
                "filter" in (select as object) &&
                entry.simultaneous !== true
            ) {
                errors.push(
                    'forEach over { set: "bound", filter } requires "simultaneous": true (CR 110.4a — the filter narrows a list of exiled cards the batch return reads)'
                );
            }
            if (entry.simultaneous === true) {
                const set = select?.set;
                if (
                    set === "graveyard" ||
                    (set === "targets" && select?.zone === "graveyard")
                ) {
                    if (!isSimultaneousReanimationBody(entry.effects)) {
                        errors.push(
                            `field "simultaneous" over ${set === "targets" ? '{ set: "targets", zone: "graveyard" }' : '{ set: "graveyard" }'} requires "effects" to be exactly [{ op: "moveZone", target: { ref: "$each" }, to: "battlefield" }] (optionally "controller") — the one CR 400.7 single-event shape the batch primitive executes`
                        );
                    }
                } else if (set === "exiledWithSource") {
                    if (!isSimultaneousExileReturnBody(entry.effects)) {
                        errors.push(
                            'field "simultaneous" over { set: "exiledWithSource" } requires "effects" to be exactly [{ op: "moveZone", target: { ref: "$each" }, from: "exile", to: "battlefield" }] (optionally "controller", "entersWithCounters", "entersAlsoAs") — the CR 607.2a linked-pile return the batch primitive executes'
                        );
                    }
                } else if (set === "bound") {
                    // CR 608.2c — "put all [permanent] cards exiled this way
                    // onto the battlefield": the frozen exile list, one event.
                    if (!isSimultaneousExileReturnBody(entry.effects)) {
                        errors.push(
                            'field "simultaneous" over { set: "bound" } requires "effects" to be exactly [{ op: "moveZone", target: { ref: "$each" }, from: "exile", to: "battlefield" }] (optionally "controller", "entersWithCounters", "entersAlsoAs") — the "cards exiled this way" return the batch primitive executes'
                        );
                    }
                } else if (set === "players") {
                    if (!isSimultaneousPlayerChoiceBody(entry.effects)) {
                        errors.push(
                            'field "simultaneous" over { set: "players" } requires "effects" to be exactly [{ op: "choice", …, bind: "$b" }, { op: "sacrifice" | "discard", …: { ref: "$b" } }], [{ op: "chooseCategorized", …, sweep }] or a tree of binding-predicate "if"s over { op: "mayPay", player: { ref: "$each" } } then { op: "dealDamage", to: { player: { ref: "$each" } } } leaves — the CR 101.4 choices-then-actions shapes the interpreter re-sequences'
                        );
                    }
                } else {
                    errors.push(
                        'field "simultaneous" is only valid with { select: { set: "graveyard" } } (CR 400.7 batch reanimation), { select: { set: "targets", zone: "graveyard" } } (the same over the announced cards), { select: { set: "exiledWithSource" } } (CR 607.2a linked-pile return), { select: { set: "bound" } } (CR 608.2c exiled-this-way return) or { select: { set: "players" } } (CR 101.4 choices-then-actions)'
                    );
                }
            }
            return errors;
        },
    },
    // CR 603.7 (ADR 0048) — grant a delayed triggered ability with an INLINE
    // nested body. The capture map / body scoping / nesting ban are checked
    // by the recursive schema and ordered ref passes.
    delayedTrigger: {
        required: {
            timing: isDelayedTiming,
            oracleText: isNonEmptyString,
            effects: isOpList,
        },
        optional: {
            capture: isCaptureMap,
            targetPlayer: isPlayerRef,
            watch: isObjectSelector,
            // CR 509.3d (issue #3809) — a non-empty list of the five colours.
            blockerColors: (v) =>
                Array.isArray(v) &&
                v.length > 0 &&
                v.every(
                    (c) =>
                        c === "W" ||
                        c === "U" ||
                        c === "B" ||
                        c === "R" ||
                        c === "G"
                ),
            targetRequirement: isInlineTargetRequirement,
            // CR 603.7b — a head the trigger expansion knows (ADR 0182).
            head: (v) => delayedHeadEvents(v) !== null,
        },
        check: (entry) => {
            const errors: string[] = [];
            if (Array.isArray(entry.effects) && entry.effects.length === 0) {
                errors.push('field "effects" must be a non-empty Op list');
            }
            if ((entry.timing === "this-turn-whenever") !== "head" in entry) {
                errors.push(
                    'field "head" is required with timing "this-turn-whenever" and valid with no other'
                );
            }
            // CR 603.3d — a phase-boundary firing is pushed onto the stack
            // with no target announcement, so its requirement would be inert.
            if (
                "targetRequirement" in entry &&
                entry.timing !== "until-end-of-your-next-turn-spell-cast" &&
                entry.timing !== "this-turn-whenever"
            ) {
                errors.push(
                    'field "targetRequirement" is only valid with timing "until-end-of-your-next-turn-spell-cast" or "this-turn-whenever"'
                );
            }
            // CR 504 / 505 — the player-scoped timings fire on ONE player's
            // step, so they demand a target player; the global-boundary
            // timings ignore one, so declaring it is a definition bug.
            const playerScoped =
                entry.timing === "next-draw-step" ||
                entry.timing === "next-main-phase" ||
                entry.timing === "player-next-turn-end-step";
            if (playerScoped && !("targetPlayer" in entry)) {
                errors.push(
                    `timing "${String(entry.timing)}" is player-scoped (CR 504/505) — field "targetPlayer" is required`
                );
            }
            // CR 603.7 — two timings are scoped EITHER way: bare, "the next
            // turn's upkeep" / "the next end step" fires at whichever comes
            // first; with a target player, "your next upkeep" / "your next end
            // step" waits for that player's own (the fire path's
            // `targetPlayerId` filter, the one Rebound already rides).
            const playerOptional =
                entry.timing === "next-upkeep" ||
                entry.timing === "next-end-step";
            if (!playerScoped && !playerOptional && "targetPlayer" in entry) {
                errors.push(
                    `field "targetPlayer" is only valid with the player-scoped timings "next-draw-step" / "next-main-phase" / "player-next-turn-end-step" (optional on "next-upkeep" / "next-end-step")`
                );
            }
            // CR 603.7a / 603.10 (issues #731 / #1470) / 509.1h — every
            // INSTANCE-SCOPED timing fires on one specific watched permanent,
            // so each demands `watch`; the phase-boundary and repeating
            // combat-watch timings fire at a step / on any creature and reject
            // it. The instance-scoped timings differ only in their firing
            // EVENT (PERMANENT_LEFT vs CREATURE_DIED vs ATTACKER_UNBLOCKED) and
            // their turn bound (the CLEANUP purge, phases.ts), never in
            // required fields.
            const instanceScoped =
                entry.timing === "leaves-battlefield" ||
                entry.timing === "leaves-battlefield-indefinite" ||
                entry.timing === "control-lost" ||
                entry.timing === "dies" ||
                entry.timing === "attacks-unblocked" ||
                entry.timing === "becomes-blocked-by" ||
                entry.timing ===
                    "this-turn-watched-creature-deals-combat-damage" ||
                entry.timing === "this-turn-watched-creature-attacks-monarch";
            if (instanceScoped && !("watch" in entry)) {
                errors.push(
                    `timing "${String(entry.timing)}" is instance-scoped (CR 603.7a) — field "watch" is required`
                );
            }
            if (!instanceScoped && "watch" in entry) {
                errors.push(
                    `field "watch" is only valid with the instance-scoped timings "leaves-battlefield" / "leaves-battlefield-indefinite" / "control-lost" / "dies" / "attacks-unblocked" / "becomes-blocked-by" / "this-turn-watched-creature-deals-combat-damage" / "this-turn-watched-creature-attacks-monarch"`
                );
            }
            // CR 509.3d (issue #3809) — the blocker condition only has a
            // blocker to read on the becomes-blocked-by watch.
            if (
                "blockerColors" in entry &&
                entry.timing !== "becomes-blocked-by"
            ) {
                errors.push(
                    'field "blockerColors" is only valid with timing "becomes-blocked-by"'
                );
            }
            return errors;
        },
    },
    // CR 603.12 — a REFLEXIVE triggered ability created by the resolving
    // effect ("Sacrifice a creature. When you do, …"). No `timing` (nothing
    // is waited for) and no `targetPlayer` / `watch` — the delayed-trigger
    // fields that scope a FUTURE firing have no reflexive analogue. The
    // capture map / body scoping / nesting ban are checked by the recursive
    // schema and ordered ref passes.
    reflexiveTrigger: {
        required: { oracleText: isNonEmptyString, effects: isOpList },
        optional: {
            capture: isReflexiveCaptureMap,
            targetRequirement: isInlineTargetRequirement,
            targetManaValueAtMost: isEffectValue,
        },
        check: (entry) => [
            ...(Array.isArray(entry.effects) && entry.effects.length === 0
                ? ['field "effects" must be a non-empty Op list']
                : []),
            ...(entry.targetManaValueAtMost !== undefined &&
            entry.targetRequirement === undefined
                ? ['"targetManaValueAtMost" needs a "targetRequirement"']
                : []),
        ],
    },
    // CR 104.2a (issue #1066) — designate the winning player, through the
    // SAME `state.gameOver` seam State-Based Actions use.
    winGame: { required: { player: isPlayerRef } },
    // CR 104.3e — the named player loses the game (the `winGame` twin).
    loseGame: { required: { player: isPlayerRef } },
    // ADR 0053 (pile division, issue #1067) — divide-then-choose. `objects`
    // is validated by shape here; `divider`/`chooser` resolve as ordinary
    // player refs (ordered ref pass); `chosenBind`/`otherBind` declare two
    // LIST bindings scoped to `chosenEffect`/`otherEffect` respectively
    // (checked by the recursive branch pass, like an `if` branch's `then`/
    // `else`). Either Op list may be EMPTY (a pile with no consequence) — no
    // non-empty cross-field rule, unlike `forEach.effects`.
    divideIntoPiles: {
        required: {
            objects: isPileObjectSelector,
            divider: isPlayerRef,
            chooser: isPlayerRef,
            dividePrompt: isNonEmptyString,
            pickPrompt: isNonEmptyString,
            chosenBind: bindingDeclaration("list", "chosenEffect"),
            otherBind: bindingDeclaration("list", "otherEffect"),
            chosenEffect: isOpList,
            otherEffect: isOpList,
        },
        check: (entry) =>
            entry.chosenBind === entry.otherBind
                ? [
                      '"chosenBind" and "otherBind" must be different binding names',
                  ]
                : [],
    },
    // CR 508.1a / 509.1a / 509.1b — a turn-scoped combat restriction grant.
    // `target` is an object selector (announced slot, `$source`, or a forEach
    // `$each`). `"cant-be-blocked"` is the CR 509.1b evasion side (Teleport,
    // Trailblazer …), routing to `setCantBeBlockedThisTurn`. `"cant-attack-all"`
    // (issue #2002 — Orim's Chant kicked) and its blocking twin
    // `"cant-block-all"` (Chaos) are the GAME-scoped modes and carry no
    // `target` at all.
    restrictCombat: {
        required: {
            restriction: (v) =>
                v === "cant-attack" ||
                v === "cant-block" ||
                v === "cant-be-blocked" ||
                v === "cant-attack-all" ||
                v === "cant-block-all" ||
                v === "must-block",
        },
        optional: {
            target: isObjectSelector,
            attacker: isObjectSelector,
            scope: (v) => v === "turn" || v === "combat",
            // CR 509.1b (issue #8168) — "… except by <filter>", read against
            // the live blocker: the battlefield-guaranteed flags, as
            // `objectMatchesFilter` passes them.
            exceptBy: (v) =>
                isCardFilter(v, {
                    allowHasAbility: true,
                    allowLiveState: true,
                    rejectHiddenZoneFields: true,
                }),
        },
        check: (entry) => {
            const problems: string[] = [];
            if (
                entry.exceptBy !== undefined &&
                entry.restriction !== "cant-be-blocked"
            )
                problems.push(
                    '"exceptBy" is only allowed when "restriction" is "cant-be-blocked"'
                );
            const gameScoped =
                entry.restriction === "cant-attack-all" ||
                entry.restriction === "cant-block-all";
            if (!gameScoped && entry.target === undefined)
                problems.push(
                    '"target" is required unless "restriction" is "cant-attack-all" or "cant-block-all"'
                );
            // CR 509.1c — the named attacker is the whole point of "must-block"
            // and meaningless on every other mode.
            if (entry.restriction === "must-block") {
                if (entry.attacker === undefined)
                    problems.push(
                        '"attacker" is required when "restriction" is "must-block"'
                    );
            } else if (entry.attacker !== undefined) {
                problems.push(
                    '"attacker" is only allowed when "restriction" is "must-block"'
                );
            }
            if (
                entry.restriction !== "must-block" &&
                entry.restriction !== "cant-attack-all" &&
                entry.scope !== undefined
            )
                problems.push(
                    '"scope" is only allowed when "restriction" is "must-block" or "cant-attack-all"'
                );
            return problems;
        },
    },
    // CR 508.1c (issue #1283) — Island Sanctuary's player-scoped "can't be
    // attacked except by flying/islandwalk" protection. `player` is the
    // protected player; no other fields.
    restrictAttackers: {
        required: { player: isPlayerRef },
    },
    // CR 702.16b/e/i (issue #674) — "you gain protection from everything until
    // your next turn" (The One Ring). `player` is the protected player; the
    // duration is intrinsic, so no other fields.
    setProtectionFromEverything: {
        required: { player: isPlayerRef },
    },
    // CR 611.2a — "You gain shroud until end of turn". `keyword` is one the
    // player-target gate reads:
    // - hexproof (CR 702.11c);
    // - hexproof from a quality `parseHexproofQuality` names (CR 702.11d);
    // - shroud (CR 702.18a).
    grantPlayerKeyword: {
        required: { player: isPlayerRef, keyword: isPlayerKeyword },
    },
    // CR 611.2c / 101.2 — "Spells you control can't be countered this turn":
    // the player whose spells the turn-scoped immunity covers.
    grantSpellCounterImmunity: {
        required: { player: isPlayerRef },
        optional: { next: isBoolean },
    },
    // CR 119.4 / 121.1 (issue #1283) — a single ranged 0..N "drawn this turn"
    // hand pick with a per-NOT-chosen life cost (Sylvan Library). `pool` is
    // the candidate-set discriminator (only `"drawn-this-turn"` today); `max`
    // is the "choose N" cap; `costPerKept` is the life paid per pool member
    // NOT put on top. No `bind` — the pick is consumed internally, mirroring
    // `putBack`.
    rangedTopdeck: {
        required: {
            player: isPlayerRef,
            pool: isRangedTopdeckPool,
            max: isEffectValue,
            costPerKept: isEffectValue,
        },
        optional: { prompt: isNonEmptyString },
    },
    // CR 201.4 / 202.3 (issue #1085) — "chooses a card name" as part of
    // resolution. `bind` is REQUIRED (a name choice nothing reads back is
    // meaningless — mirrors `choice`'s own required `bind`). `nameRestriction`
    // (CR 201.4a — Desperate Research's "other than a basic land card name",
    // Cabal Therapy's "a nonland card name") is optional.
    // CR 701.38 (issue #2071) — vote among a non-targeted battlefield set and
    // bind the winners. `candidates` is exactly the `forEach` PERMANENTS
    // selector (same checker, `set: "permanents"` pinned): a vote over players
    // or a bound list has no card. `bind` is REQUIRED — the winners are the
    // Op's whole product.
    vote: {
        required: {
            candidates: isVoteCandidates,
            prompt: isNonEmptyString,
            bind: bindingDeclaration("picks"),
        },
    },
    nameCard: {
        required: {
            player: isPlayerRef,
            prompt: isNonEmptyString,
            bind: bindingDeclaration("picks"),
        },
        optional: {
            nameRestriction: isNameRestriction,
            // CR 607.2d — also remember the name on the source permanent.
            recordOnSource: (v: unknown) => v === true,
        },
    },
    // CR 205.3m (issue #3721) — "Choose a creature type." during resolution.
    // `bind` is REQUIRED, exactly as it is on `nameCard`: the chosen type is
    // the whole product of the Op, and a choice nothing reads back is a
    // prompt with no effect. CR 205.3m's table is the whole legal space,
    // narrowed only by `exclude` below.
    chooseCreatureType: {
        required: {
            player: isPlayerRef,
            prompt: isNonEmptyString,
            bind: bindingDeclaration("picks"),
        },
        // CR 205.3m (issue #3809) — "a creature type other than Wall"
        // (Unnatural Selection). Each entry must itself be a creature type
        // from CR 205.3m's table: excluding a non-type excludes nothing,
        // which is a definition bug the validator should name.
        optional: {
            exclude: (v) =>
                Array.isArray(v) &&
                v.length > 0 &&
                v.every(
                    (t) => typeof t === "string" && CREATURE_SUBTYPES.has(t)
                ),
        },
    },
    // CR 205.3i — "Choose a land type" during resolution, the land-type
    // sibling of `chooseCreatureType` above; `bind` is REQUIRED for the same
    // reason. `basic` narrows the table to the five basic land types
    // (CR 305.6, "a basic land type"); it has no `false` form.
    chooseLandType: {
        required: {
            player: isPlayerRef,
            prompt: isNonEmptyString,
            bind: bindingDeclaration("picks"),
        },
        optional: {
            basic: (v) => v === true,
        },
    },
    // CR 701.20a reveal / CR 401.4 look (issue #1085) — deterministic sibling
    // of `lookDistribute`: PUBLICLY reveal the top `look` cards to every player
    // (transient dialog + persistent known-to-all), put every FILTER-matching
    // card into hand with no player choice, and send the rest to
    // `destination`. `filter` is REQUIRED but MAY be the match-all `{}` — a
    // public reveal-and-keep-all (Dark Confidant) that `lookDistribute`'s PRIVATE
    // keep-all (`take` = `look`) cannot express, so the two are NOT redundant.
    // `bind` (optional) snapshots the first card put into hand.
    digMatchingToHand: {
        required: {
            player: isPlayerRef,
            look: isEffectValue,
            filter: isCardFilter,
            destination: isDigMatchingDestination,
        },
        optional: { bind: bindingDeclaration("snapshot") },
    },
};

/** Names of the Ops that have a static field schema — used by the coverage
 *  guard test to keep schemas 1:1 with the registry and the interpreter. */
export const SCHEMA_OP_NAMES: readonly string[] = Object.keys(OP_SCHEMAS);

// --- Field kinds, derived from the tagged schema (issue #4451) ---------------
// Every reader that needs "which fields are amounts / binding declarations /
// open a new script scope" reads it here, from the predicates the rows above
// already use, rather than from a list of its own.

/** The kind tag on a schema predicate, when it carries one. */
function fieldKindOf(check: FieldCheck): TaggedFieldCheck | undefined {
    const tagged = check as FieldCheck & Partial<TaggedFieldCheck>;
    return tagged.fieldKind === undefined
        ? undefined
        : (tagged as TaggedFieldCheck);
}

/** Every `[field, predicate]` of one Op's schema — required first, then
 *  optional, each in its row's declaration order. */
function schemaFieldsOf(op: string): readonly [string, FieldCheck][] {
    const schema = (OP_SCHEMAS as Record<string, OpSchema | undefined>)[op];
    if (schema === undefined) return [];
    return Object.entries(schema.required).concat(
        Object.entries(schema.optional ?? {})
    );
}

/** The field names of Op `op`'s schema, in schema order. */
export function schemaFieldNamesOf(op: string): readonly string[] {
    return schemaFieldsOf(op).map(([field]) => field);
}

/** Every Op field whose value is a runtime AMOUNT (an `EffectValue`, CR 107.1)
 *  somewhere in the `EffectOp` union — a GLOBAL key-name set, as the smoke
 *  generator's own-argument read uses it (ADR 0105 § 7.1): the amount-tagged
 *  fields plus the amount fields nested inside a compound value they admit. */
export const AMOUNT_KEYS: ReadonlySet<string> = new Set(
    SCHEMA_OP_NAMES.flatMap((op) =>
        schemaFieldsOf(op).flatMap(([field, check]) => {
            const kind = fieldKindOf(check);
            if (kind?.fieldKind === "amount")
                return [field].concat(kind.innerAmounts ?? []);
            if (kind?.fieldKind === "amountHost") return kind.innerAmounts;
            return [];
        })
    )
);

/** Every key whose value opens an independently-scoped script: the nesting
 *  fields of the one child-list authority (`SCRIPT_HOST_FIELDS`, beside
 *  `childOpArrays`), plus the schema fields whose value owns its own scripts
 *  (a token spec). The filtered-hand-count walk (CR 402.3 / 701.20a) stops at
 *  each, because each is re-entered and checked in its own scope. */
export const NESTED_SCRIPT_KEYS: ReadonlySet<string> = new Set([
    ...Object.values(SCRIPT_HOST_FIELDS).flat(),
    ...SCHEMA_OP_NAMES.flatMap((op) =>
        schemaFieldsOf(op)
            .filter(
                ([, check]) => fieldKindOf(check)?.fieldKind === "scriptScope"
            )
            .map(([field]) => field)
    ),
]);

/** One binding an Op declares through one of its fields. */
export interface BindingDeclaration {
    readonly field: string;
    readonly binding: BindingKind;
    /** The sibling script field the name is visible in, and only there. */
    readonly scopedTo?: string;
}

const BINDING_DECLARATIONS_BY_OP: ReadonlyMap<
    string,
    readonly BindingDeclaration[]
> = new Map(
    SCHEMA_OP_NAMES.map((op) => [
        op,
        schemaFieldsOf(op).flatMap(([field, check]): BindingDeclaration[] => {
            const kind = fieldKindOf(check);
            if (kind?.fieldKind !== "bindingDeclaration") return [];
            return [
                kind.scopedTo === undefined
                    ? { field, binding: kind.binding }
                    : { field, binding: kind.binding, scopedTo: kind.scopedTo },
            ];
        }),
    ])
);

/** The bindings Op `op` declares, field by field, in schema order — empty for
 *  an Op with none, or a name with no schema (which the schema pass already
 *  reports). */
export function bindingDeclarationsOf(
    op: unknown
): readonly BindingDeclaration[] {
    return typeof op === "string"
        ? (BINDING_DECLARATIONS_BY_OP.get(op) ?? [])
        : [];
}

/** Property paths legal in a NUMERIC ref position (amount / count).
 *  `manaValue` (issue #680) reads a `moveZone` reanimation `bind`'s CR 202.3
 *  mana value (Reanimate). `isPermanentCard` (issue #1311) reads a snapshot's
 *  "1"/"0" CR 205/110.1 flag captured at bind time (Lion Sash: "if it was a
 *  permanent card…"). */
const NUMBER_REF_PROPERTIES = new Set([
    "power",
    "toughness",
    "manaValue",
    "isPermanentCard",
]);
/** Property paths legal in a PLAYER ref position (a player selector). */
// "owner" (issue #1106) — CR 108.3, the immutable owner captured alongside
// controller in the same snapshot `bind` (Recoil: "return it to its owner's
// hand, that player discards" — distinct from `.controller` whenever a
// control-magic effect diverges the two, e.g. Spinal Embrace then Recoil).
const PLAYER_REF_PROPERTIES = new Set(["controller", "owner"]);

/** ADR 0046 — deep JSON-purity check: only null, booleans, finite numbers,
 *  strings, arrays and plain objects (no undefined values, functions,
 *  RegExp, Date, Map, class instances, NaN/Infinity). Anything else would
 *  be silently mangled or dropped by `JSON.stringify`. */
function findImpurity(value: unknown, path: string): string | null {
    if (value === null) return null;
    switch (typeof value) {
        case "boolean":
        case "string":
            return null;
        case "number":
            return Number.isFinite(value)
                ? null
                : `${path}: non-finite number ${String(value)}`;
        case "object":
            break;
        default:
            return `${path}: non-JSON value of type ${typeof value}`;
    }
    if (Array.isArray(value)) {
        for (let i = 0; i < value.length; i++) {
            const err = findImpurity(value[i], `${path}[${i}]`);
            if (err) return err;
        }
        return null;
    }
    if (Object.getPrototypeOf(value) !== Object.prototype) {
        return `${path}: non-plain object (${Object.prototype.toString.call(value)})`;
    }
    const entries2 = Object.entries(value);
    for (let j = 0; j < entries2.length; j++) {
        const [key, entry] = entries2[j];
        if (entry === undefined) return `${path}.${key}: undefined value`;
        const err = findImpurity(entry, `${path}.${key}`);
        if (err) return err;
    }
    return null;
}

/** One recorded `ref` use: the ref string and whether it sits in a numeric, a
 *  player, a picks, a boolean, or an object position (which decides its legal
 *  shape, its legal property paths, and the binding family it may name). */
interface RefUse {
    ref: string;
    /** `name` (issue #2065) is the `EffectCardFilter.name` position, split OUT
     *  of `picks` where it used to sit. It is the only position that accepts
     *  the reserved `$target<N>.name` ref, and an EXPLICIT kind is what keeps
     *  that acceptance from leaking: were it still `picks`, `$target0.name`
     *  would have to be accepted for `moveZone.cards` and `choice.candidates`
     *  too, where the interpreter has no reader for it and would silently
     *  resolve nothing. The `picks` branch's other rules (bare name, picks or
     *  list family) still apply to a `name` ref that is NOT the reserved
     *  shape — a `nameCard` / `choice` binding, issues #1085 / #1104. */
    kind:
        | "number"
        | "player"
        | "picks"
        | "boolean"
        | "object"
        | "name"
        /** A SUBTYPE position (`EffectCardFilter.subtype`, issue #3721;
         *  `setSubtype.subtypes`, issue #3809): a bare picks-shaped
         *  `chooseCreatureType` binding, OR the reserved
         *  `$source.chosenSubtype` — which no other position may accept. */
        | "subtype"
        /** `counter.target` (issue #3206) — a SPELL on the stack, not a
         *  battlefield permanent. Its own position because the two are
         *  resolved by different functions with different presence rechecks
         *  (`resolveStackObjectRef` vs `resolveObjectRef`), so an `object`
         *  field appearing here — or a `stack-object` field appearing in an
         *  ordinary `target` position — would resolve to nothing at runtime
         *  and silently skip its Op. */
        | "stack-object"
        /** `boundCount.of` (CR 701.23h): a snapshot binding declared inside
         *  an EARLIER sibling `forEach` body, read across its iterations —
         *  the `iterated` family, which no other position accepts. */
        | "iterated";
    /** CR 400.7e (issue #4127) — set on the refs under `moveZone`'s `target`,
     *  the one position whose Op has a graveyard-card executor, and therefore
     *  the only one that may read a `graveyard-card` `$event` field. A flag
     *  rather than a new `kind`: every OTHER ref in that position (an
     *  announced slot, a snapshot, `$source`) is an ordinary object ref and
     *  must keep every object-position check. */
    graveyardCardPosition?: true;
    /** CR 202.3e — set on the ref under `manaValue.of`: a mana value is read
     *  off a spell on the stack as well as off a permanent, so the position
     *  also takes a `stack-object` `$event` field. */
    stackObjectPosition?: true;
    /** CR 112.1 — set on the refs under `moveSpellFromStack.target`, the one
     *  position that reads a stack sweep's `$each` (a `spell` binding). */
    spellPosition?: true;
}

/** Walks an Op's parameters collecting every `{ ref }` use, tagged by
 *  position. A ref under a `player` / `controller` / `zoneOwnerId` key is a
 *  player ref (issue #920 — a `choice` Op's zone-owner override); a ref
 *  under a `cards` / `permanents` key is a picks ref (issues #805/#807 — reads
 *  a choice Op's picks); a ref under a `target` / `to` / `of` key is an object
 *  ref (issue #807 — acts ON / reads the referenced permanent, `$each`; `of` is
 *  a `counters` value's object selector); any other ref is
 *  numeric (amount / count). `count` specs are traversed so a ref in their
 *  `controller` is caught too. `if` predicates and branch Op lists are NOT
 *  walked here — the caller handles them explicitly (boolean-binding refs and
 *  per-branch scoping). */
function collectRefUses(value: unknown, keyHint: string, out: RefUse[]): void {
    if (typeof value !== "object" || value === null) return;
    if (Array.isArray(value)) {
        for (let j = 0; j < value.length; j++) {
            const v = value[j];
            collectRefUses(v, keyHint, out);
        }
        return;
    }
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj);
    if (keys.length === 1 && keys[0] === "ref" && typeof obj.ref === "string") {
        out.push({
            ref: obj.ref,
            kind:
                keyHint === "player" ||
                keyHint === "controller" ||
                keyHint === "zoneOwnerId" ||
                // ADR 0053 (pile division) — divideIntoPiles's `divider` /
                // `chooser` player refs.
                keyHint === "divider" ||
                keyHint === "chooser"
                    ? "player"
                    : keyHint === "cards" ||
                        keyHint === "permanents" ||
                        // `mayPay`'s dynamically-derived cost (issue #1150):
                        // `manaCostOf` is a bare picks ref — the object an
                        // earlier `choice` Op selected. Its `$event` form is
                        // a stack object (issue #4335), routed below.
                        (keyHint === "manaCostOf" &&
                            !obj.ref.startsWith("$event.") &&
                            obj.ref !== "$source") ||
                        // `grantCastFromExile`'s `card` field (issue #1156)
                        // — a bare picks ref naming a `choice` Op's bind or
                        // an exile's `bindAll`; the grant reaches every card.
                        keyHint === "card" ||
                        // `exileSelf`'s `encodedOn` (CR 702.99a) — the same
                        // shape: the creature a `choice` Op picked.
                        keyHint === "encodedOn" ||
                        // `EffectCountSpec.picks` (issue #3807) — the
                        // picks-family binding a graveyard `count` narrows to
                        // ("each land card discarded this way"). The only
                        // field in the vocabulary named `picks`.
                        keyHint === "picks"
                      ? "picks"
                      : // `EffectCardFilter.name` (issues #1085 / #2065) — its
                        // own kind, because it accepts BOTH a bare ref naming a
                        // `nameCard`/`choice` binding (the picks-shaped case)
                        // and the reserved `$target<N>.name`, which no other
                        // position may accept. See `RefUse.kind`.
                        keyHint === "name"
                        ? "name"
                        : // `EffectCardFilter.subtype` (issue #3721) — the
                          // `chooseCreatureType` binding read back as the
                          // chosen type. Routed to `picks`, NOT to `name`:
                          // both are bare refs naming a picks-shaped
                          // single-string binding, but `name` additionally
                          // admits the reserved `$target<N>.name`, which is a
                          // CARD NAME and names no subtype — accepting it here
                          // would validate a filter that then matches nothing
                          // at runtime, the silent shape this pass exists to
                          // turn into an error. Without a row here the generic
                          // walk calls a bare ref a NUMERIC position.
                          // Its own `subtype` kind (issue #3809) so the
                          // reserved `$source.chosenSubtype` is accepted
                          // here and nowhere else; `setSubtype.subtypes`
                          // shares it.
                          keyHint === "subtype" || keyHint === "subtypes"
                          ? "subtype"
                          : // `counter.target` (issue #3206) — routed here under
                            // a SYNTHETIC key by the per-entry walk, because the
                            // bare key `target` is shared by a dozen Ops that all
                            // mean a battlefield object. See its collection site.
                            keyHint === "counterTarget" ||
                              // `mayPay.cost.manaCostOf` as `$event.spell`
                              // (issue #4335) — read off the spell ON THE
                              // STACK by `resolveStackObjectRef`.
                              (keyHint === "manaCostOf" &&
                                  obj.ref !== "$source")
                            ? "stack-object"
                            : keyHint === "target" ||
                                // `mayPay.cost.manaCostOf` as `$source` —
                                // "pay ITS mana cost", the ability's own
                                // source on the battlefield.
                                keyHint === "manaCostOf" ||
                                keyHint === "to" ||
                                keyHint === "of" ||
                                // `moveCounters.onto` (issue #11428) — the
                                // receiving permanent, an `EffectObjectSelector`
                                // exactly like `target`; its `source` shares the
                                // `createTokenCopy.source` row below.
                                keyHint === "onto" ||
                                // `attach.attachment` (issue #3248) — the
                                // attached object when it is not `$source`, an
                                // `EffectObjectSelector` exactly like `target`
                                // (`{ ref: "$each" }` over a target group).
                                keyHint === "attachment" ||
                                // `dealDamage.to`'s `{ attackTargetOf }` (issue
                                // #3244) — names the ATTACKING CREATURE, an
                                // `EffectObjectSelector` exactly like `target`.
                                keyHint === "attackTargetOf" ||
                                // `fight`'s two combatants (CR 701.14a) — each an
                                // `EffectObjectSelector` exactly like `target`
                                // (`{ ref: "$source" }` for "this creature
                                // fights"). No other Op field is named either.
                                keyHint === "creature" ||
                                keyHint === "other" ||
                                // `choice`'s `candidates[]` (Barrin's Spite) — the
                                // already-known battlefield objects the pick is
                                // narrowed to, each an `EffectObjectSelector`
                                // exactly like `target`.
                                keyHint === "candidates" ||
                                // `createTokenCopy`'s `source` (issue #1459) — the
                                // runtime permanent being copied, an
                                // `EffectObjectSelector` exactly like `target`
                                // (Ocelot Pride's `{ ref: "$each" }`, issue #1461).
                                // The only other `source` field in the vocabulary
                                // (`moveZone`'s zone discriminator) is a string
                                // literal, never a `{ ref }` object, so it never
                                // reaches this branch.
                                keyHint === "source" ||
                                // `objectMatchesFilter` (issue #1747) — the live
                                // object under test, an `EffectObjectSelector`
                                // exactly like `target` (`{ ref: "$source" }` on
                                // Figure of Destiny's stage gates).
                                keyHint === "objectMatchesFilter" ||
                                // `sharesColor` / `with` (issue #1955) — the two
                                // objects whose live colours the Guard Dogs gate
                                // intersects, each an `EffectObjectSelector` exactly
                                // like `target`. No other field in the vocabulary is
                                // named `with`.
                                keyHint === "sharesColor" ||
                                // `EffectCardFilter.sharesCreatureTypeWith` (issue
                                // #6618) — the object whose last-known creature
                                // types the filter compares, an
                                // `EffectObjectSelector` exactly like `target`;
                                // tagged `graveyardCardPosition` below.
                                keyHint === "sharesCreatureTypeWith" ||
                                // `sameColors` (issue #3806) — `sharesColor`'s
                                // set-equality twin, same two object-selector
                                // positions, sharing the `with` row below.
                                keyHint === "sameColors" ||
                                // `sharesMostCommonColor` (issue #5409) — the one
                                // object selector compared against the colour census.
                                keyHint === "sharesMostCommonColor" ||
                                keyHint === "with" ||
                                // `targetMatchesGraveyardFilter` (issue #2385) — the
                                // announced graveyard-zone target under test, an
                                // `EffectObjectSelector` exactly like `target` /
                                // `objectMatchesFilter`. Review finding: this row
                                // was missing, so a `{ ref: "$each" }` here mis-tagged
                                // as "number" and a forEach's `$each` form was
                                // rejected as a malformed ref even though the predicate
                                // routes it through the identical object-selector path
                                // one line below (`collectRefUses(p.
                                // targetMatchesGraveyardFilter, "targetMatchesGraveyardFilter", out)`).
                                keyHint === "targetMatchesGraveyardFilter" ||
                                // `addSubtype`'s `enchantRestriction.host` (CR
                                // 303.4, issue #2471) — the ONE specific object the
                                // granted enchant clause names ("enchant creature
                                // put onto the battlefield with Necromancy"), an
                                // `EffectObjectSelector` exactly like `target` and
                                // resolved to an instance id at grant time. Same
                                // omission class as `targetMatchesGraveyardFilter`
                                // above: the slice that added the field shipped
                                // with only a `{ target: n }` exerciser, and a
                                // `{ ref: "$reanimated" }` host — the bound-ref
                                // form the field's own doc comment describes — was
                                // mis-tagged "number" and rejected as a malformed
                                // ref (issue #2392). No other field in the
                                // vocabulary is named `host`.
                                keyHint === "host" ||
                                // `restrictCombat`'s `attacker` (CR 509.1c, issue
                                // #3713) — the object a "must-block" requirement
                                // names, an `EffectObjectSelector` exactly like
                                // `target` (`{ ref: "$source" }` on Rampant
                                // Elephant). Without a row a bare ref here
                                // mis-tags "number" and `$source` is rejected.
                                keyHint === "attacker" ||
                                // `moveZone`'s `attachTo` (CR 303.4f) — the
                                // host a returning Aura enters attached to, an
                                // `EffectObjectSelector` like `target`.
                                keyHint === "attachTo"
                              ? "object"
                              : "number",
            // CR 400.7e (issue #6618) — `sharesCreatureTypeWith` reads only
            // the referent's characteristics, so it may name the card a zone
            // change put into a graveyard (`$event.card`), unlike every other
            // object position.
            ...(keyHint === "sharesCreatureTypeWith"
                ? { graveyardCardPosition: true as const }
                : {}),
        });
        return;
    }
    // domain — { domain: { of, times? } } (CR 702 preamble, issue #1066): `of`
    // here is a PLAYER position, unlike every other value member's
    // object-family `of` (`counters`/`manaValue`). Handled BEFORE the generic
    // recursion below so a ref under `domain.of` isn't mis-tagged "object" by
    // the shared `of` convention those two members established. The optional
    // `times` multiplier (a plain number, no ref grammar of its own) is
    // allowed alongside `of` without falling through to generic recursion —
    // review finding on issue #1066/PR #1091: a bare `keys.length === 1`
    // check would mis-tag `of` as "object" the moment `times` co-exists.
    if (
        keyHint === "domain" &&
        keys.includes("of") &&
        keys.every((k) => k === "of" || k === "times")
    ) {
        collectRefUses(obj.of, "player", out);
        return;
    }
    // devotion — { devotion: { of, color } } (CR 700.5, issue #2070): `of` is
    // a PLAYER position, same reasoning as `domain`'s. `color` is a plain
    // WUBRG literal with no ref grammar (the generic fallback below would
    // recurse into it too, but a bare string immediately no-ops there — this
    // early return exists only to route `of` correctly).
    if (
        keyHint === "devotion" &&
        keys.includes("of") &&
        keys.every((k) => k === "of" || k === "color")
    ) {
        collectRefUses(obj.of, "player", out);
        return;
    }
    // lifeGainedThisTurn — { lifeGainedThisTurn: { of } } (CR 119.3, issue
    // #1457): `of` is a PLAYER position, same as `domain`'s and for the same
    // reason. Handled before the generic recursion so a ref under it isn't
    // mis-tagged "object" by the `of`-key convention `counters`/`manaValue`
    // established.
    if (
        keyHint === "lifeGainedThisTurn" &&
        keys.length === 1 &&
        keys[0] === "of"
    ) {
        collectRefUses(obj.of, "player", out);
        return;
    }
    // lifeLostThisTurn — { lifeLostThisTurn: { of } } (CR 119.3 / 119.4,
    // issue #3237): the life-gain twin's PLAYER position, for the same reason.
    if (
        keyHint === "lifeLostThisTurn" &&
        keys.length === 1 &&
        keys[0] === "of"
    ) {
        collectRefUses(obj.of, "player", out);
        return;
    }
    // cardsDrawnThisTurn — { cardsDrawnThisTurn: { of } } (CR 121.1, issue
    // #3240): `of` is a PLAYER position, same as `lifeGainedThisTurn`'s and
    // for the same reason. Handled before the generic recursion so a ref under
    // it isn't mis-tagged "object" by the `of`-key convention
    // `counters`/`manaValue` established.
    if (
        keyHint === "cardsDrawnThisTurn" &&
        keys.length === 1 &&
        keys[0] === "of"
    ) {
        collectRefUses(obj.of, "player", out);
        return;
    }
    // spellsCastThisTurn — { spellsCastThisTurn: { of, colors? } } (CR
    // 601.2i): `of` is a PLAYER position; `colors` holds no refs.
    if (
        keyHint === "spellsCastThisTurn" &&
        keys.every((k) => k === "of" || k === "colors")
    ) {
        collectRefUses(obj.of, "player", out);
        return;
    }
    // nontokenCreaturesToGraveyardThisTurn — { nontokenCreaturesToGraveyardThisTurn: { of } } (CR 700.4): `of` is a PLAYER
    // position, routed before the generic recursion like `cardsDrawnThisTurn`.
    if (
        keyHint === "nontokenCreaturesToGraveyardThisTurn" &&
        keys.length === 1 &&
        keys[0] === "of"
    ) {
        collectRefUses(obj.of, "player", out);
        return;
    }
    // creaturesDiedUnderControlThisTurn — { creaturesDiedUnderControlThisTurn: { of } } (CR 700.4): `of` is a PLAYER
    // position, routed before the generic recursion like `cardsDrawnThisTurn`.
    if (
        keyHint === "creaturesDiedUnderControlThisTurn" &&
        keys.length === 1 &&
        keys[0] === "of"
    ) {
        collectRefUses(obj.of, "player", out);
        return;
    }
    // sacrificedThisTurn (CR 701.21a): `of` is a PLAYER position.
    if (
        keyHint === "sacrificedThisTurn" &&
        keys.every((k) => k === "of" || k === "filter")
    ) {
        collectRefUses(obj.of, "player", out);
        return;
    }
    // creaturesExiledUnderControlThisTurn (CR 406.2): `of` is a PLAYER position.
    if (
        keyHint === "creaturesExiledUnderControlThisTurn" &&
        keys.length === 1 &&
        keys[0] === "of"
    ) {
        collectRefUses(obj.of, "player", out);
        return;
    }
    // opponentsAttackedThisCombat — { opponentsAttackedThisCombat: { of } } (CR 702.121a): `of` is a PLAYER
    // position, routed before the generic recursion like `cardsDrawnThisTurn`.
    if (
        keyHint === "opponentsAttackedThisCombat" &&
        keys.length === 1 &&
        keys[0] === "of"
    ) {
        collectRefUses(obj.of, "player", out);
        return;
    }
    // speed — { speed: { of } } (CR 702.179f): `of` is a PLAYER position,
    // routed before the generic recursion like `cardsDrawnThisTurn`.
    if (keyHint === "speed" && keys.length === 1 && keys[0] === "of") {
        collectRefUses(obj.of, "player", out);
        return;
    }
    // greatestPower / totalPower — { <key>: { of, filter? } } (CR 208.1): `of`
    // is a PLAYER position; the filter recurses as a battlefield count's does.
    if (CREATURE_POWER_VALUES.some((k) => k === keyHint) && "of" in obj) {
        collectRefUses(obj.of, "player", out);
        if ("filter" in obj) collectRefUses(obj.filter, "filter", out);
        return;
    }
    // greatestManaValue — { greatestManaValue: { zone, of } } (CR 202.3): `of`
    // is a PLAYER position; `zone` is a plain literal with no ref grammar.
    if (keyHint === "greatestManaValue" && "of" in obj) {
        collectRefUses(obj.of, "player", out);
        return;
    }
    // lifeTotal — { lifeTotal: { of } } (CR 119.1): `of` is a PLAYER position,
    // routed before the generic recursion like `speed`.
    if (keyHint === "lifeTotal" && keys.length === 1 && keys[0] === "of") {
        collectRefUses(obj.of, "player", out);
        return;
    }
    // unspentMana — { unspentMana: { of, type } } (CR 701.10f): `of` is a
    // PLAYER position; `type` is a plain literal with no ref grammar.
    if (keyHint === "unspentMana" && "of" in obj) {
        collectRefUses(obj.of, "player", out);
        return;
    }
    // playerCounters — { playerCounters: { of, type } } (CR 122.1, issue
    // #1969): `of` is a PLAYER position, same reasoning as `domain`'s. `type`
    // is a plain closed-vocabulary literal with no ref grammar (the generic
    // fallback would recurse into it and immediately no-op on a bare string —
    // this early return exists only to route `of` correctly, so a ref under it
    // isn't mis-tagged "object" by the `of`-key convention the OBJECT-scoped
    // `counters`/`manaValue` established).
    if (
        keyHint === "playerCounters" &&
        keys.includes("of") &&
        keys.every((k) => k === "of" || k === "type")
    ) {
        collectRefUses(obj.of, "player", out);
        return;
    }
    // manaValue — { manaValue: { of } } (CR 202.3): the OBJECT position the
    // generic recursion gives it, open to a spell on the stack besides.
    if (keyHint === "manaValue" && keys.length === 1 && keys[0] === "of") {
        const uses: RefUse[] = [];
        collectRefUses(obj.of, "of", uses);
        for (let i = 0; i < uses.length; i++)
            out.push({ ...uses[i]!, stackObjectPosition: true as const });
        return;
    }
    // sum — { sum: { of, read, zone, player } } (CR 122 / 404, issue #3243):
    // `of` is a PICKS position (a bare `choice`/`bindAll` binding name), NOT
    // the OBJECT position the same key means on `counters`/`manaValue`, and
    // `player` is a PLAYER position. Both are routed here, before the generic
    // recursion below, for the same reason `domain` routes its own `of`: the
    // fallback keys off the CHILD key name, so `of` would be mis-tagged
    // "object" and a legitimate picks binding rejected as a family mismatch.
    // `read` / `zone` are bare string literals with no ref grammar.
    // setSize — { setSize: { of } } (issue #3244): `of` is a PICKS position,
    // routed here for `sum`'s reason right below.
    if (keyHint === "setSize" && keys.length === 1 && keys[0] === "of") {
        collectRefUses(obj.of, "cards", out);
        return;
    }
    // boundCount — { boundCount: { of, controller?, owner? } } (CR 701.23h): `of` is
    // an ITERATED position (a binding of an earlier forEach body, read across
    // its iterations), `controller` and `owner` PLAYER positions.
    if (
        keyHint === "boundCount" &&
        keys.includes("of") &&
        keys.every((k) => k === "of" || k === "controller" || k === "owner")
    ) {
        const of = obj.of as { ref?: unknown } | undefined;
        if (typeof of?.ref === "string") {
            out.push({ ref: of.ref, kind: "iterated" });
        }
        collectRefUses(obj.controller, "player", out);
        collectRefUses(obj.owner, "player", out);
        return;
    }
    if (
        keyHint === "sum" &&
        keys.includes("of") &&
        keys.every(
            (k) => k === "of" || k === "read" || k === "zone" || k === "player"
        )
    ) {
        collectRefUses(obj.of, "cards", out);
        collectRefUses(obj.player, "player", out);
        return;
    }
    // `{ opponentOf: EffectPlayerRef }` (issue #1568) — the wrapped ref
    // occupies the EXACT SAME player position as the wrapping key (it is
    // still a player selector, just phrased as "the opponent of ..."), so it
    // must recurse with the SAME `keyHint` — NOT the child key name
    // "opponentOf", which the generic fallback below would otherwise use and
    // mis-tag as `kind: "number"`.
    if (keys.length === 1 && keys[0] === "opponentOf") {
        collectRefUses(obj.opponentOf, keyHint, out);
        return;
    }
    const entries2 = Object.entries(obj);
    for (let j = 0; j < entries2.length; j++) {
        const [k, v] = entries2[j];
        collectRefUses(v, k, out);
    }
}

/** Splits `"$binding.property"`; returns `null` when malformed. */
function parseRef(ref: string): { binding: string; property: string } | null {
    const dot = ref.indexOf(".");
    if (!ref.startsWith("$") || dot < 0) return null;
    return { binding: ref.slice(0, dot), property: ref.slice(dot + 1) };
}

/** The binding families. A SNAPSHOT binding (destroy/exile `bind`, the implicit
 *  `$source`, a permanents-set `$each`) stores the bound object's power/
 *  toughness/controller/id; a PICKS binding (a `choice` Op's `bind`) stores the
 *  chooser's submitted instance ids; a BOOLEAN binding (a `mayPay` Op's `bind`,
 *  issue #806) stores a paid/declined bit; a PLAYER binding (a players-set
 *  `$each`, issue #807) stores the current player id. Ref positions are
 *  family-typed — value/`.controller` refs read snapshots, picks positions read
 *  picks, an `if` binding predicate reads a boolean, object positions read a
 *  snapshot, bare player positions read a player — so the interpreter
 *  interprets the persisted value unambiguously. */
// A LIST binding (ADR 0049) stores a frozen `string[]` of instance
// ids captured by a `delayedTrigger` list-valued capture; only a
// `forEach { set: "bound", ref }` reads it (as its iterated member set), so it
// has no scalar ref position — a `.property` / object / player / picks / boolean
// ref naming a list binding is a family mismatch (checkRefUse reports it).
// `forEach { set: "bound" }` ALSO accepts a PICKS binding as its iterated ref
// (widened issue #1284): a `choice` Op's picks and a delayedTrigger/
// divideIntoPiles list capture are the identical `string[]` runtime storage,
// distinguished only by provenance — the family check on `s.set === "bound"`
// (below, in `checkOpListRefs`) accepts either.
// A NUMBER binding (CR 107.1c / 107.3f, issues #1701 / #1421) stores the
// amount a numeric nomination settled on — paid (`payVariableMana`) or merely
// chosen (`chooseNumber`) — or the count a whole-zone `moveZone`
// moved (`bindCount`), as a TAGGED single value. It is read ONLY
// by a bare ref in a NUMERIC value position (`count: { ref: "$paid" }`) — a
// position that had no bare-ref reader at all before this family existed, so
// nothing else can claim it and nothing it displaces.
type BindingKind =
    | "snapshot"
    | "picks"
    | "boolean"
    | "player"
    | "list"
    | "number"
    /** A snapshot binding declared inside a `forEach` body, as seen AFTER
     *  that construct: one capture per iteration, readable only as a whole
     *  through `boundCount` (CR 701.23h). Every single-object position
     *  rejects it — after the sweep there is no one object it names. */
    | "iterated"
    /** A targets-set `forEach` `$each`: the snapshot of one announced
     *  target, which may be a PLAYER (CR 115.4). It reads wherever the
     *  `{ target: n }` slot it stands for reads — every snapshot position,
     *  and a bare player position, where a permanent member skips the Op. */
    | "target"
    /** A stack-narrowed targets-set `forEach` `$each` (`zone: "stack"`): the
     *  snapshot of one announced SPELL. Read only by a stack verb's object
     *  position (`spellPosition`); every battlefield position rejects it, as a
     *  `{ target: n }` spell slot would resolve to nothing there. */
    | "spell";

/** Whether `family` holds a bindSnapshot capture — a snapshot, or a
 *  targets-set `$each` (whose member is snapshotted the same way). */
function holdsSnapshot(family: BindingKind): boolean {
    return family === "snapshot" || family === "target";
}

/** The zone owner of a public-zone set whose cards each sit in their OWN
 *  owner's zone (CR 400.3) — a sweep's. Never equal to a serialized player ref. */
const ANY_ZONE_OWNER = "*";

/** The `destroy.bindAll` names a `forEach` body declares, directly or under an
 *  `if` (an iteration whose branch did not run captured nothing). */
function destroyedCardSets(body: readonly unknown[]): string[] {
    return body.flatMap((raw) => {
        if (typeof raw !== "object" || raw === null) return [];
        const op = raw as Record<string, unknown>;
        if (op.op === "destroy")
            return typeof op.bindAll === "string" ? [op.bindAll] : [];
        if (op.op !== "if") return [];
        return [op.then, op.else].flatMap((branch) =>
            Array.isArray(branch) ? destroyedCardSets(branch) : []
        );
    });
}

/** Declares, in `declared`, every UNSCOPED binding `entry`'s Op declares — each
 *  field its schema tags `bindingDeclaration(kind)`, in schema order, in the
 *  family the tag names (issue #4451; a scoped pile binding is declared in its
 *  branch's own scope instead). A binding is visible only AFTER its Op and
 *  unique within its scope; `$each` is the forEach construct's alone (issue
 *  #807). Returns the names this entry newly declared. */
function declareOpBindings(
    entry: Record<string, unknown>,
    at: string,
    declared: Map<string, BindingKind>,
    errors: string[]
): ReadonlySet<string> {
    const added = new Set<string>();
    const entries = bindingDeclarationsOf(entry.op);
    for (let i = 0; i < entries.length; i++) {
        const { field, binding, scopedTo } = entries[i];
        if (scopedTo !== undefined) continue;
        const name = entry[field];
        if (typeof name !== "string") continue;
        if (name === "$each") {
            errors.push(
                `${at}: ${field} "$each" is reserved — only the forEach construct binds it (issue #807)`
            );
        } else if (declared.has(name)) {
            errors.push(
                `${at}: ${field} "${name}" re-declares an existing binding — binding names must be unique within a script`
            );
        } else {
            declared.set(name, binding);
            added.add(name);
        }
    }
    return added;
}

/** Collects the boolean-binding refs an `if` predicate reads (issue #806): a
 *  `{ binding }` or `{ not: { binding } }` form names a boolean binding. A
 *  comparison predicate's numeric refs (`left` / `right`) are collected as
 *  ordinary numeric refs. */
function collectPredicateRefUses(predicate: unknown, out: RefUse[]): void {
    if (typeof predicate !== "object" || predicate === null) return;
    const p = predicate as Record<string, unknown>;
    if (typeof p.binding === "string") {
        out.push({ ref: p.binding, kind: "boolean" });
        return;
    }
    if (
        typeof p.not === "object" &&
        p.not !== null &&
        typeof (p.not as { binding?: unknown }).binding === "string"
    ) {
        out.push({
            ref: (p.not as { binding: string }).binding,
            kind: "boolean",
        });
        return;
    }
    // picksNonEmpty (issue #1287) — names a picks binding (a `choice` Op's
    // `bind`), same family as `discard`/`sacrifice`'s bare `cards`/
    // `permanents` refs.
    if (
        typeof p.picksNonEmpty === "object" &&
        p.picksNonEmpty !== null &&
        typeof (p.picksNonEmpty as { ref?: unknown }).ref === "string"
    ) {
        out.push({
            ref: (p.picksNonEmpty as { ref: string }).ref,
            kind: "picks",
        });
        return;
    }
    // targetIsAnother (issue #1315) — an announced target slot (`{ target: n }`),
    // never a `$binding` string, so there is nothing for the ordered ref pass
    // to resolve (a target slot's existence isn't binding-tracked, mirroring
    // every other Op's `{ target: n }` object selector).
    if (typeof p.targetIsAnother === "object" && p.targetIsAnother !== null) {
        return;
    }
    // picksMatchFilter (issue #1343) — names a picks binding (same family as
    // picksNonEmpty), plus a player-position ref on `player`.
    if (
        typeof p.picksMatchFilter === "object" &&
        p.picksMatchFilter !== null &&
        typeof (p.picksMatchFilter as { ref?: unknown }).ref === "string"
    ) {
        out.push({
            ref: (p.picksMatchFilter as { ref: string }).ref,
            kind: "picks",
        });
        collectRefUses(p.player, "player", out);
        return;
    }
    // boundMatchesFilter (Minsc & Boo) — names an object SNAPSHOT binding
    // (the `object` position's family), no player ref.
    if (
        typeof p.boundMatchesFilter === "object" &&
        p.boundMatchesFilter !== null &&
        typeof (p.boundMatchesFilter as { ref?: unknown }).ref === "string"
    ) {
        out.push({
            ref: (p.boundMatchesFilter as { ref: string }).ref,
            kind: "object",
        });
        return;
    }
    // objectMatchesFilter (issue #1747) — an object SELECTOR, which may itself
    // be a ref (`$source` / a forEach `$each` / a bound snapshot); route it
    // through the shared object-position collector so a dangling binding is
    // caught exactly as at every other selector site.
    if ("objectMatchesFilter" in p) {
        collectRefUses(p.objectMatchesFilter, "objectMatchesFilter", out);
        // issue #2388 — the optional `controlledBy` player scope may itself be
        // a ref (`{ controllerOf: "$host" }`); route it through the shared
        // player-position collector so a dangling binding is caught here too.
        if (p.controlledBy !== undefined) {
            collectRefUses(p.controlledBy, "controlledBy", out);
        }
        return;
    }
    // targetMatchesGraveyardFilter (issue #2385) — an object SELECTOR (same
    // routing as objectMatchesFilter), plus a player-position ref on `player`
    // (same routing as picksMatchFilter's `player`).
    if ("targetMatchesGraveyardFilter" in p) {
        collectRefUses(
            p.targetMatchesGraveyardFilter,
            "targetMatchesGraveyardFilter",
            out
        );
        collectRefUses(p.player, "player", out);
        return;
    }
    // sharesColor (issue #1955) — TWO object selectors, each of which may be a
    // ref; route both through the shared object-position collector.
    if ("sharesColor" in p) {
        collectRefUses(p.sharesColor, "sharesColor", out);
        collectRefUses(p.with, "with", out);
        return;
    }
    // sameColors (issue #3806) — `sharesColor`'s twin: TWO object selectors,
    // routed through the same shared object-position collector.
    if ("sameColors" in p) {
        collectRefUses(p.sameColors, "sameColors", out);
        collectRefUses(p.with, "with", out);
        return;
    }
    // sharesMostCommonColor (issue #5409) — ONE object selector, routed
    // through the same shared object-position collector.
    if ("sharesMostCommonColor" in p) {
        collectRefUses(p.sharesMostCommonColor, "sharesMostCommonColor", out);
        return;
    }
    // Comparison: numeric refs on either side.
    collectRefUses(p.left, "left", out);
    collectRefUses(p.right, "right", out);
}

/** The `$event` scope threaded through the ref pass (ADR 0049, issue #865).
 *  `eventType` is the firing event's type at a triggered-ability site (undefined
 *  at spell / activated sites — `$event` is then illegal); `inDelayedBody` marks
 *  a `delayedTrigger` body, where `$event` is illegal even at a trigger site
 *  (the firing event is gone at fire time). */
interface EventScope {
    /** CR 603.2 — EVERY event type the trigger fires on: one member for the
     *  common scalar `event`, several for an Oracle line spanning more than one
     *  engine event ("whenever a creature attacks or blocks"). `undefined` at a
     *  site with no firing event at all (a spell, an activated ability). */
    eventTypes: readonly string[] | undefined;
    inDelayedBody: boolean;
}

/** CR 603.2 — a `TriggeredAbility.event` (scalar or array) as the list every
 *  `$event` check walks. `undefined` stays `undefined`: a site with no firing
 *  event is not a trigger firing on nothing. */
function eventTypeList(
    event: string | readonly string[] | undefined
): readonly string[] | undefined {
    if (event === undefined) return undefined;
    return typeof event === "string" ? [event] : event;
}

/**
 * ADR 0049 — the censused row a `$event.<field>` ref resolves to, across every
 * event type the trigger fires on.
 *
 * A multi-event trigger's firing event is a DIFFERENT member each time, so a
 * field censused for only some of them would be a ref that reads a value on
 * one firing and silently nothing on the next — exactly the fail-open shape
 * the census exists to prevent. Both halves are therefore required: the field
 * must be censused for EVERY member, and with ONE family (the family decides
 * the ref position, and a ref cannot be in two positions at once).
 *
 * Returns the row (any member's — they agree), or the reason it is not one.
 */
function eventFieldRowAcross(
    eventTypes: readonly string[],
    field: string
):
    | { readonly ok: true; readonly row: EventFieldRow }
    | { readonly ok: false; readonly reason: string } {
    let found: EventFieldRow | undefined;
    for (let i = 0; i < eventTypes.length; i++) {
        const eventType = eventTypes[i];
        const row = getEventFieldRow(eventType, field);
        if (!row)
            return {
                ok: false,
                reason: `"${field}" is not a censused field for event "${eventType}" (EVENT_FIELD_REGISTRY, ADR 0049)`,
            };
        if (found !== undefined && found.family !== row.family)
            return {
                ok: false,
                reason: `"${field}" is a ${found.family} field on one of this trigger's events and a ${row.family} field on "${eventType}" (EVENT_FIELD_REGISTRY, ADR 0049)`,
            };
        found = row;
    }
    // An `event: []` is not expressible (`GameEventType | GameEventType[]` with
    // a factory always writing at least one), so this is unreachable; it is
    // spelled out rather than asserted because "no member disagreed" must not
    // read as "every member agreed" when there were none.
    if (found === undefined)
        return { ok: false, reason: "this trigger declares no event type" };
    return { ok: true, row: found };
}

/** Validates a `$event.<field>` ref (ADR 0049, issue #865). Legal ONLY at a
 *  trigger site (`eventType` known) and NOT inside a delayed body. The field
 *  must be censused for the trigger's event type, and its registry family must
 *  match the ref's POSITION (an object field in an object position, a player
 *  field in a player position). */
function checkEventRef(
    use: RefUse,
    eventScope: EventScope,
    at: string,
    errors: string[]
): void {
    const field = use.ref.slice(use.ref.indexOf(".") + 1);
    if (eventScope.inDelayedBody) {
        errors.push(
            `${at}: "$event" ref "${use.ref}" is not legal in a delayedTrigger body — the firing event is gone at fire time (ADR 0049); capture the field into a binding instead`
        );
        return;
    }
    if (eventScope.eventTypes === undefined) {
        errors.push(
            `${at}: "$event" ref "${use.ref}" is only legal at a triggered-ability site (ADR 0049) — there is no firing event at a spell / activated site`
        );
        return;
    }
    const resolved = eventFieldRowAcross(eventScope.eventTypes, field);
    if (!resolved.ok) {
        errors.push(`${at}: "$event" ref "${use.ref}" — ${resolved.reason}`);
        return;
    }
    const row = resolved.row;
    // Family must match the ref position: an object, stack-object or player
    // id at the matching id position, a magnitude at a numeric one.
    const positionFamily =
        use.kind === "object"
            ? "object"
            : use.kind === "player"
              ? "player"
              : use.kind === "stack-object"
                ? "stack-object"
                : use.kind === "number"
                  ? "number"
                  : undefined;
    if (positionFamily === undefined) {
        errors.push(
            `${at}: "$event" ref "${use.ref}" appears in a ${use.kind} position — an $event ref reads an object, a stack object or a player id, or a number, not a ${use.kind} value`
        );
        return;
    }
    // CR 400.7e (issue #4127) — a graveyard-card field reads a card in a
    // graveyard, legal only where the Op can move one (`moveZone.target`).
    if (row.family === "graveyard-card") {
        if (positionFamily !== "object" || use.graveyardCardPosition !== true)
            errors.push(
                `${at}: "$event" ref "${use.ref}" is a graveyard-card field — it is legal only as moveZone's target or an EffectCardFilter.sharesCreatureTypeWith referent, the positions that read a card in a graveyard (CR 400.7e)`
            );
        return;
    }
    if (row.family === "stack-object" && use.stackObjectPosition === true)
        return;
    if (row.family !== positionFamily) {
        errors.push(
            `${at}: "$event" ref "${use.ref}" is a ${row.family} field in a ${positionFamily} position — the EVENT_FIELD_REGISTRY family must match the ref position`
        );
    }
}

/** The family a `forEach` declares its `$each` in, read off the selector. A
 *  graveyard-narrowed targets set holds cards alone, so it stays a snapshot. */
function forEachMemberKind(
    select: Record<string, unknown> | null
): BindingKind {
    if (select?.set === "players") return "player";
    if (select?.set === "targets" && select.zone === undefined) return "target";
    if (select?.set === "targets" && select.zone === "stack") return "spell";
    return "snapshot";
}

/** Validates one recorded ref use against the bindings declared so far, pushing
 *  a human-readable error for a dangling binding, a family mismatch, or an
 *  unknown property path. */
function checkRefUse(
    use: RefUse,
    declared: ReadonlyMap<string, BindingKind>,
    at: string,
    errors: string[],
    eventScope: EventScope
): void {
    // `$event.<field>` (ADR 0049, issue #865) — resolved live from the firing
    // event, not a stored binding. Site / census / family are checked here.
    if (use.ref.startsWith("$event.")) {
        checkEventRef(use, eventScope, at, errors);
        return;
    }
    // CR 208.1 + CR 608.2h (issue #10361) — a NUMERIC position accepts the
    // reserved `$target<N>.power` / `.toughness`: the announced target's live
    // stat (Rabid Bite's "equal to its power"). Undeclared like `$target<N>.name` below and
    // for the same reason — no Op binds it, the interpreter reads it from
    // `ctx.targets`, and an unfilled or illegal slot skips the Op (CR 608.2b).
    // Any other position falls through and is refused by the binding rules.
    if (use.kind === "number" && parseTargetStatRef(use.ref) !== null) {
        return;
    }
    // `EffectCardFilter.name` (issue #2065) — the ONE position that accepts
    // the reserved `$target<N>.name` ref: the announced target's own live
    // name, readable with no preceding bind (Winnow). Accepted here WITHOUT
    // consulting `declared`, exactly like `$event.<field>` above and for the
    // same reason — no Op binds it; the interpreter reads it from
    // `ctx.targets`. A slot that was never announced resolves to undefined at
    // resolution and the filter matches nothing (CR 608.2b), so there is
    // nothing to check statically: the announced-target count is a property of
    // the CARD's `targetRequirement`, not of the script.
    //
    // Everything else in a `name` position falls through to the bare-binding
    // rules below: `$target0` with no property, or `$target0.power`, are
    // NEITHER the reserved ref (parse fails) NOR a declared binding, so they
    // are rejected there — fail-closed by construction rather than by an
    // extra check here.
    if (use.kind === "name" && parseTargetNameRef(use.ref) !== null) {
        return;
    }
    // Subtype position (issue #3809) — the reserved `$source.chosenSubtype`
    // (CR 607.2d: the type chosen as the source entered) is read off the
    // source by the interpreter, never from the binding store, so nothing
    // declares it. Every other subtype ref is a bare picks binding below.
    if (use.kind === "subtype" && use.ref === SOURCE_CHOSEN_SUBTYPE_REF) {
        return;
    }
    // `EffectCardFilter.name` (issue #2711) — the OTHER property-path ref a
    // `name` position accepts: `$<binding>.name`, the CR 608.2h last-known name
    // of an object SNAPSHOT binding. Unlike `$target<N>.name` this one DOES
    // name a declared binding, so it is family-checked here: only a snapshot
    // carries a name slot, and a picks/player/boolean/list binding read through
    // it would resolve to nothing at runtime and silently match no card.
    // Checked BEFORE the bare-binding branch below, which rejects every dotted
    // ref in a `name` position.
    if (use.kind === "name" && use.ref.includes(".")) {
        const binding = parseSnapshotNameRef(use.ref);
        if (binding === null) {
            errors.push(
                `${at}: name ref "${use.ref}" has unknown property path — a name position reads a bare binding, "$target<N>.name", or "$<binding>.name"`
            );
            return;
        }
        const family = declared.get(binding);
        if (family === undefined) {
            errors.push(
                `${at}: ref "${use.ref}" references undefined binding "${binding}" — no earlier Op binds it`
            );
            return;
        }
        if (!holdsSnapshot(family)) {
            errors.push(
                `${at}: ref "${use.ref}" names a ${family} binding in a name position — ".name" reads a SNAPSHOT binding (any bind outside choice/mayPay/nameCard, e.g. destroy/exile/moveZone/sacrifice, or a graveyard/permanents-set forEach "$each"). A snapshot written by something other than bindSnapshot carries no name slot and resolves to nothing — fail-closed, never a silent match-everything.`
            );
        }
        return;
    }
    // Iterated position (`boundCount.of`, CR 701.23h): a bare binding that an
    // EARLIER sibling `forEach` body declared as a snapshot — the only family
    // whose every iteration's capture is still readable after the sweep.
    if (use.kind === "iterated") {
        const family = use.ref.includes(".")
            ? undefined
            : declared.get(use.ref);
        if (family !== "iterated") {
            errors.push(
                `${at}: boundCount ref "${use.ref}" must name a snapshot binding declared inside an earlier forEach body (an exile/destroy/… "bind" in its effects)${family === undefined ? "" : `, not a ${family} binding`}`
            );
        }
        return;
    }
    // Bare-binding positions (no property path): picks (#805), boolean
    // (#806, an `if` predicate), and the non-reserved half of a `name`
    // position (a `nameCard` / `choice` binding, issues #1085 / #1104 —
    // stored as picks).
    if (
        use.kind === "picks" ||
        use.kind === "boolean" ||
        use.kind === "name" ||
        use.kind === "subtype"
    ) {
        if (use.ref.includes(".")) {
            errors.push(
                `${at}: ${use.kind} ref "${use.ref}" must be a bare binding name (no property path)`
            );
            return;
        }
        const family = declared.get(use.ref);
        if (family === undefined) {
            errors.push(
                `${at}: ref "${use.ref}" references undefined binding "${use.ref}" — no earlier Op binds it`
            );
            return;
        }
        // A "picks" position (a bare picks ref, e.g. `moveZone`'s `cards`)
        // ALSO accepts a "list" binding (ADR 0049 `delayedTrigger` capture /
        // ADR 0053 `divideIntoPiles` pile bind) — both are the identical
        // `string[]` storage shape, distinguished only by provenance; a
        // `choice` Op's picks and a divideIntoPiles pile are equally valid
        // inputs to a bare-picks-ref consumer.
        const ok =
            use.kind === "boolean"
                ? family === "boolean"
                : family === "picks" || family === "list";
        if (!ok) {
            // A `name` position reads the same picks-shaped storage a `picks`
            // position does (issue #1085) — its wanted family and hint are
            // the picks ones, not the boolean ones.
            const wantsPicks = use.kind !== "boolean";
            const wanted = wantsPicks ? "picks" : "boolean";
            errors.push(
                `${at}: ref "${use.ref}" names a ${family} binding in a ${use.kind} position — a ${use.kind} position reads a ${wanted} binding (${wantsPicks ? "a choice Op's bind or a list binding" : "a mayPay Op's bind"})`
            );
        }
        return;
    }
    // Object position (issue #807): a BARE snapshot ref — in practice the
    // permanents-set `$each` (the only snapshot whose object is still expected
    // on the battlefield when acted on).
    if (use.kind === "object") {
        if (use.ref.includes(".")) {
            errors.push(
                `${at}: object ref "${use.ref}" must be a bare binding name (no property path)`
            );
            return;
        }
        const family = declared.get(use.ref);
        if (family === undefined) {
            errors.push(
                `${at}: ref "${use.ref}" references undefined binding "${use.ref}" — no earlier Op binds it (bare object refs are the forEach "$each" of a permanents set)`
            );
            return;
        }
        // CR 112.1 — a spell sweep's member is read by a stack verb alone,
        // and a stack verb reads nothing else as a bare ref.
        if (use.spellPosition === true || family === "spell") {
            if (use.spellPosition !== true || family !== "spell")
                errors.push(
                    `${at}: ref "${use.ref}" names a ${family} binding — a spell on the stack (a forEach { set: "targets", zone: "stack" } "$each") is read by a stack verb's target alone`
                );
            return;
        }
        if (!holdsSnapshot(family)) {
            errors.push(
                `${at}: ref "${use.ref}" names a ${family} binding in an object position — object refs read a permanents-set "$each" snapshot`
            );
        }
        return;
    }
    // Player position, BARE shape (issue #807): the players-set `$each`. A
    // player ref WITH a property (`$x.controller`) falls through to the
    // snapshot-property path below.
    if (use.kind === "player" && !use.ref.includes(".")) {
        const family = declared.get(use.ref);
        if (family === undefined) {
            errors.push(
                `${at}: ref "${use.ref}" references undefined binding "${use.ref}" — no earlier Op binds it (bare player refs are the forEach "$each" of a players set)`
            );
            return;
        }
        if (family !== "player" && family !== "target") {
            errors.push(
                `${at}: ref "${use.ref}" names a ${family} binding in a bare player position — only a players-set or targets-set forEach "$each" reads as a player`
            );
        }
        return;
    }
    // Numeric position, BARE shape (CR 107.1b / 107.3f, issue #1701): the
    // amount a numeric nomination settled on, read as an `EffectValue`
    // (`count: { ref: "$paid" }`). Before this family a bare ref here was
    // always malformed — every numeric read needed a `.power` / `.toughness` /
    // `.manaValue` property — so accepting it costs no earlier shape. The
    // family check is what keeps a snapshot or a boolean out of a numeric
    // position, where the interpreter would resolve nothing (CR 608.2b) and
    // the Op would silently skip.
    if (use.kind === "number" && !use.ref.includes(".")) {
        const family = declared.get(use.ref);
        if (family === undefined) {
            errors.push(
                `${at}: ref "${use.ref}" references undefined binding "${use.ref}" — no earlier Op binds it (a bare numeric ref reads a chooseNumber / payVariableMana Op's bind, a whole-zone moveZone's bindCount or a coinFlipSeries count)`
            );
            return;
        }
        if (family !== "number") {
            errors.push(
                `${at}: ref "${use.ref}" names a ${family} binding in a bare numeric position — only a chooseNumber / payVariableMana Op's bind, a whole-zone moveZone's bindCount or a coinFlipSeries count is a number binding; power/toughness/manaValue refs read a snapshot with a property path`
            );
        }
        return;
    }
    const parsed = parseRef(use.ref);
    if (!parsed) {
        errors.push(`${at}: malformed ref "${use.ref}"`);
        return;
    }
    const family = declared.get(parsed.binding);
    if (family === undefined) {
        errors.push(
            `${at}: ref "${use.ref}" references undefined binding "${parsed.binding}" — no earlier Op binds it`
        );
        return;
    }
    if (!holdsSnapshot(family)) {
        errors.push(
            `${at}: ref "${use.ref}" names a ${family} binding in a ${use.kind} position — power/toughness/manaValue/controller refs read snapshot bindings`
        );
        return;
    }
    // CR 400.7d — the reserved cast-time reads, numeric and off `$source`
    // alone: no other snapshot carries them. The family check above has already
    // refused them at a spell site, where `$source` is undeclared.
    if (use.kind === "number" && SOURCE_CAST_NUMBER_REFS.has(use.ref)) {
        return;
    }
    const legal =
        use.kind === "player" ? PLAYER_REF_PROPERTIES : NUMBER_REF_PROPERTIES;
    if (!legal.has(parsed.property)) {
        errors.push(
            `${at}: ref "${use.ref}" has unknown property path ".${parsed.property}" in a ${use.kind} position`
        );
    }
}

/** Counts the `{ ref }` occurrences of `$name` (bare or property) in a value. */
function countBindingRefs(value: unknown, name: string): number {
    if (Array.isArray(value))
        return value.reduce<number>((n, v) => n + countBindingRefs(v, name), 0);
    if (typeof value !== "object" || value === null) return 0;
    let n = 0;
    const entries2 = Object.entries(value);
    for (let i = 0; i < entries2.length; i++) {
        const [k, v] = entries2[i];
        if (
            k === "ref" &&
            typeof v === "string" &&
            (v === name || v.startsWith(name + "."))
        ) {
            n += 1;
        } else {
            n += countBindingRefs(v, name);
        }
    }
    return n;
}

/** CR 400.7e — a `delayedTrigger` capture of a `graveyard-card` `$event` field
 *  re-binds, at fire time, a card in a graveyard. Only `moveZone`'s return path
 *  (`from: "graveyard"` or `to: "battlefield"`) reads such a binding; any other
 *  Op would skip silently (CR 608.2b fail-open), so each body read of it must be
 *  exactly that `moveZone` target. */
function checkGraveyardCardCaptureReads(
    entry: Record<string, unknown>,
    at: string,
    errors: string[],
    eventScope: EventScope
): void {
    const capture = entry.capture;
    const body = entry.effects;
    if (
        !capture ||
        typeof capture !== "object" ||
        !Array.isArray(body) ||
        eventScope.eventTypes === undefined
    ) {
        return;
    }
    const entries2 = Object.entries(capture);
    for (let j = 0; j < entries2.length; j++) {
        const [name, src] = entries2[j];
        const ref = (src as { ref?: unknown } | null)?.ref;
        if (typeof ref !== "string" || !ref.startsWith("$event.")) continue;
        const resolved = eventFieldRowAcross(
            eventScope.eventTypes,
            ref.slice(ref.indexOf(".") + 1)
        );
        if (!resolved.ok || resolved.row.family !== "graveyard-card") continue;
        body.forEach((op, i) => {
            const refs = countBindingRefs(op, name);
            if (refs === 0) return;
            const o = op as Record<string, unknown>;
            const target = o.target as { ref?: unknown } | undefined;
            const ok =
                o.op === "moveZone" &&
                refs === 1 &&
                target?.ref === name &&
                (o.from === "graveyard" || o.to === "battlefield");
            if (!ok) {
                errors.push(
                    `${at}: effects[${i}] reads "${name}", a captured graveyard card ("${ref}", CR 400.7e) — only a moveZone target with from: "graveyard" or to: "battlefield" can act on it; any other Op would skip silently`
                );
            }
        });
    }
}

/** Checks one `delayedTrigger` capture source (ADR 0048) against the bindings
 *  declared BEFORE the Op (captures resolve at scheduling time, in the outer
 *  scope). A bare ref must name a snapshot or player binding (single-value —
 *  picks/boolean/list bindings cannot cross the boundary as a bare ref). A
 *  property ref must be `.controller` on a snapshot. A `{ select }` LIST source
 *  (ADR 0049, issue #866) resolves its own `combatPartners` set at cast time —
 *  it names no outer binding, so nothing is checked here (shape already passed
 *  `isCaptureMap`). */
function checkCaptureSource(
    name: string,
    source: unknown,
    declared: ReadonlyMap<string, BindingKind>,
    at: string,
    errors: string[],
    eventScope: EventScope,
    /** CR 603.12 — a `reflexiveTrigger` capture carries the recorded binding
     *  VERBATIM instead of flattening it to a single id, so the single-value
     *  restriction below does not apply: a picks binding crosses as picks, a
     *  list as a list. (`$event` stays illegal either way — a reflexive
     *  ability has no firing event; the caller's `isReflexiveCaptureMap`
     *  already rejects that shape, and the `inDelayedBody` branch below
     *  catches any that slips through.) */
    verbatim = false
): void {
    if (typeof source !== "object" || source === null) return; // literal
    const obj = source as Record<string, unknown>;
    // `{ select: { set: "bound", ref } }` (issue #3812) freezes an EARLIER
    // Op's picks/list binding — the ids themselves, so a snapshot, player or
    // number binding has nothing to freeze and is refused.
    const select = obj.select as Record<string, unknown> | undefined;
    if (select?.set === "bound" && typeof select.ref === "string") {
        const family = declared.get(select.ref);
        if (family === undefined) {
            errors.push(
                `${at}: capture "${name}" select ref "${select.ref}" references undefined binding "${select.ref}" — no earlier Op binds it`
            );
        } else if (family !== "picks" && family !== "list") {
            errors.push(
                `${at}: capture "${name}" select ref "${select.ref}" names a ${family} binding — a bound list capture freezes a picks or list binding (issue #3812)`
            );
        }
        return;
    }
    if (typeof obj.ref !== "string") return; // target slot — nothing to check
    const ref = obj.ref;
    // `$event.<field>` capture (ADR 0049, issue #865) — legal at a trigger
    // site's scheduling scope (a delayedTrigger capture map is resolved at fire
    // time, while the firing event is still live). Site legality and census are
    // checked here; the fire-time re-binding family is decided by
    // `captureBindingKind`. The `"object"` and `"player"` families are both
    // fine as a capture SOURCE — both store a single id string that
    // `runDelayedTriggerBody` can re-seed at fire time. So is
    // `"graveyard-card"` (CR 400.7e): the id survives the zone change, and the
    // fire-time re-seed falls back to the graveyard, binding the card for
    // `moveZone`'s `from: "graveyard"` return path. `"stack-object"` is
    // NOT (issue #3206): its id names a STACK ITEM, and the fire-time
    // re-binding looks the captured id up on the battlefield, then the
    // graveyard, then exile. A spell still on the stack is found nowhere and
    // the binding is silently dropped; a spell that RESOLVED into a permanent
    // binds that permanent, which is a different object the author never
    // named (CR 400.7 — a resolving spell becomes a new object). Both are
    // fail-OPEN, which is the failure this census exists to prevent, so the
    // family is refused here rather than at the one consumer.
    if (ref.startsWith("$event.")) {
        const field = ref.slice(ref.indexOf(".") + 1);
        if (eventScope.inDelayedBody || eventScope.eventTypes === undefined) {
            errors.push(
                `${at}: capture "${name}" "$event" ref "${ref}" is only legal at a triggered-ability site (ADR 0049)`
            );
            return;
        }
        const resolved = eventFieldRowAcross(eventScope.eventTypes, field);
        if (!resolved.ok) {
            errors.push(
                `${at}: capture "${name}" "$event" ref "${ref}" — ${resolved.reason}`
            );
            return;
        }
        const row = resolved.row;
        if (row.family === "number") {
            errors.push(
                `${at}: capture "${name}" "$event" ref "${ref}" is a number field — a capture re-binds an object or a player at fire time, and no delayed body reads a captured magnitude yet`
            );
            return;
        }
        if (row.family === "stack-object") {
            errors.push(
                `${at}: capture "${name}" "$event" ref "${ref}" is a stack-object field — a capture is re-bound at FIRE time by looking the id up on the battlefield/graveyard/exile, where a stack item is never found (and a spell that resolved is a different object, CR 400.7). Capture a permanent or player field instead`
            );
        }
        return;
    }
    if (!ref.includes(".")) {
        const family = declared.get(ref);
        if (family === undefined) {
            errors.push(
                `${at}: capture "${name}" ref "${ref}" references undefined binding "${ref}" — no earlier Op binds it`
            );
            return;
        }
        // An `iterated` binding is a set of per-iteration rows only
        // `boundCount` can read in place: carried verbatim it would arrive
        // under a name no iteration ever wrote, and read nothing.
        if (family === "iterated") {
            errors.push(
                `${at}: capture "${name}" ref "${ref}" names an iterated binding (a forEach body's snapshot, readable after the sweep only through boundCount) — it cannot be captured`
            );
            return;
        }
        if (verbatim) return;
        if (!holdsSnapshot(family) && family !== "player") {
            errors.push(
                `${at}: capture "${name}" ref "${ref}" names a ${family} binding — only single-value snapshot/player bindings can cross to fire time (list captures are a tracked grammar gap, ADR 0048)`
            );
        }
        return;
    }
    const parsed = parseRef(ref);
    if (!parsed || parsed.property !== "controller") {
        errors.push(
            `${at}: capture "${name}" ref "${ref}" — only ".controller" property captures are supported (a power/toughness capture has no fire-time re-binding, ADR 0048)`
        );
        return;
    }
    const family = declared.get(parsed.binding);
    if (family === undefined) {
        errors.push(
            `${at}: capture "${name}" ref "${ref}" references undefined binding "${parsed.binding}" — no earlier Op binds it`
        );
    } else if (!holdsSnapshot(family)) {
        errors.push(
            `${at}: capture "${name}" ref "${ref}" — ".controller" reads a snapshot binding, not a ${family} binding`
        );
    }
}

/** The binding family a `delayedTrigger` capture key declares INSIDE the body
 *  scope (ADR 0048). A `.controller` capture carries a player id → player
 *  binding at fire time; a bare ref inherits its outer family; a target slot
 *  or a literal re-binds as a snapshot when the captured id is a live
 *  permanent (the fire-time seeding rule) — snapshot is the static family. */
function captureBindingKind(
    source: unknown,
    declared: ReadonlyMap<string, BindingKind>,
    eventTypes: readonly string[] | undefined
): BindingKind {
    if (typeof source === "object" && source !== null) {
        // LIST-valued capture (ADR 0049, issue #866): the body binding is a
        // `string[]` list — a `forEach { set: "bound", ref }` iterates it.
        if ("select" in source) return "list";
        const ref = (source as Record<string, unknown>).ref;
        if (typeof ref === "string") {
            // `$event.<field>` capture (ADR 0049) — the fire-time family
            // follows the registry family: an object field re-binds as a live
            // snapshot, a player field as a player binding (runDelayedTriggerBody
            // seeds each accordingly). Checked BEFORE the generic `.`-property
            // branch below (an `$event.blockerId` also contains a dot).
            if (ref.startsWith("$event.") && eventTypes?.length) {
                const field = ref.slice(ref.indexOf(".") + 1);
                const resolved = eventFieldRowAcross(eventTypes, field);
                return resolved.ok && resolved.row.family === "player"
                    ? "player"
                    : "snapshot";
            }
            if (ref.includes(".")) return "player"; // `.controller` capture
            const outer = declared.get(ref);
            if (outer === "player") return "player";
        }
    }
    return "snapshot";
}

/** The binding family a `reflexiveTrigger` capture key declares INSIDE the
 *  body scope (CR 603.12). Unlike `captureBindingKind`, a BARE ref keeps its
 *  outer family wholesale — the interpreter carries the recorded binding
 *  across verbatim rather than flattening it to an instance id, so a picks
 *  binding is still picks inside the body (what lets an `if
 *  picksMatchFilter` gate read the sacrificed creature's card in the
 *  graveyard) and a snapshot is still a snapshot (what lets `$sac.power`
 *  read CR 608.2h last-known information). A `.controller` capture still
 *  narrows to a player binding; a literal / target slot re-binds as a
 *  snapshot, same as the delayed path. */
function reflexiveCaptureBindingKind(
    source: unknown,
    declared: ReadonlyMap<string, BindingKind>
): BindingKind {
    if (typeof source === "object" && source !== null) {
        if ("value" in source) return "number";
        const ref = (source as Record<string, unknown>).ref;
        if (typeof ref === "string") {
            if (ref.includes(".")) return "player"; // `.controller` capture
            const outer = declared.get(ref);
            if (outer !== undefined) return outer;
        }
    }
    return "snapshot";
}

/** An announced Target an earlier Op in the script took out of its zone
 *  (issue #2988): where that Op is, its name, the zones the object left, and
 *  whether it ran on every path or only inside a branch / iteration body. */
interface TargetRemoval {
    readonly at: string;
    readonly op: string;
    readonly zones: ReadonlySet<TargetZone>;
    readonly onSomePaths: boolean;
}

/** Announced Target slot → the removal that took it. */
type RemovedTargets = Map<number, TargetRemoval>;

/** The Ops whose registry row declares `removesTarget`, keyed by name. */
const TARGET_REMOVING_OPS: ReadonlyMap<
    string,
    NonNullable<(typeof EFFECT_OP_REGISTRY)[number]["removesTarget"]>
> = new Map(
    EFFECT_OP_REGISTRY.flatMap((row) =>
        row.removesTarget ? [[row.op, row.removesTarget] as const] : []
    )
);

const TARGET_READS_BY_MEMBER: ReadonlyMap<string, TargetInformationRead> =
    new Map(TARGET_INFORMATION_READS.map((read) => [read.member, read]));

/** The announced slot a `{ target: n }` value names, or undefined. */
function announcedSlot(value: unknown): number | undefined {
    if (typeof value !== "object" || value === null) return undefined;
    const slot = (value as { target?: unknown }).target;
    return typeof slot === "number" && Number.isInteger(slot) && slot >= 0
        ? slot
        : undefined;
}

/** Every `TARGET_INFORMATION_READS` reference in one Op's own fields, with
 *  the slot it reads. A `NESTED_SCRIPT_KEYS` field is walked in its own
 *  scope, never as part of the Op that carries it. */
function collectTargetReads(
    value: unknown,
    out: { read: TargetInformationRead; slot: number }[]
): void {
    if (typeof value !== "object" || value === null) return;
    if (Array.isArray(value)) {
        for (let i = 0; i < value.length; i++) {
            const v = value[i];
            collectTargetReads(v, out);
        }
        return;
    }
    const entries2 = Object.entries(value);
    for (let i = 0; i < entries2.length; i++) {
        const [key, v] = entries2[i];
        if (NESTED_SCRIPT_KEYS.has(key)) continue;
        const read = TARGET_READS_BY_MEMBER.get(key);
        if (read) {
            const slot = announcedSlot(
                read.slot === "self" ? v : (v as { of?: unknown } | null)?.of
            );
            if (slot !== undefined) out.push({ read, slot });
        }
        collectTargetReads(v, out);
    }
}

/** CR 608.2h — refuses an Op that reads information about an announced
 *  Target an earlier Op of this script took out of the zone that read
 *  consults (issue #2988). The interpreter can only skip such a read (CR
 *  608.2b), so the clause silently never happens; the fix is always available
 *  in the DSL, and the message names both. */
function checkRemovedTargetReads(
    entry: Record<string, unknown>,
    at: string,
    removed: RemovedTargets,
    errors: string[]
): void {
    if (removed.size === 0) return;
    const reads: { read: TargetInformationRead; slot: number }[] = [];
    collectTargetReads(entry, reads);
    for (let i = 0; i < reads.length; i++) {
        const { read, slot } = reads[i];
        const removal = removed.get(slot);
        if (!removal) continue;
        const zones = read.zones.filter((z) => removal.zones.has(z));
        if (zones.length === 0) continue;
        errors.push(
            `${at}: Op "${String(entry.op)}" reads { ${read.member} } of announced Target ${slot} after ${removal.at} (Op "${removal.op}") removed it from the ${zones.join(" / ")}${removal.onSomePaths ? " on some paths" : ""} — the read finds nothing and its Op is skipped (CR 608.2b) where CR 608.2h wants last known information. Bind a snapshot of the object before the removal and read the bound object instead, or order this Op before the removing one`
        );
    }
}

/** Records the announced Target this Op removes, if its registry row says it
 *  removes one. A zone equal to the Op's own `to` is not left. */
function recordTargetRemoval(
    entry: Record<string, unknown>,
    at: string,
    removed: RemovedTargets
): void {
    const removes =
        typeof entry.op === "string"
            ? TARGET_REMOVING_OPS.get(entry.op)
            : undefined;
    if (!removes) return;
    const slot = announcedSlot(entry[removes.field]);
    if (slot === undefined) return;
    const zones = new Set(removes.from.filter((z) => z !== entry.to));
    if (zones.size === 0) return;
    const prior = removed.get(slot);
    if (prior && !prior.onSomePaths) return;
    removed.set(slot, {
        at,
        op: entry.op as string,
        zones,
        onSomePaths: false,
    });
}

/** Folds the removals a nested list made into the enclosing scope: they
 *  happened only on the paths that ran it (a branch, a mode, an iteration
 *  body that may run zero times), so a read past the construct is refused
 *  with "on some paths". */
function mergeNestedRemovals(
    outer: RemovedTargets,
    nested: RemovedTargets
): void {
    nested.forEach((removal, slot) => {
        if (outer.has(slot)) return;
        outer.set(slot, { ...removal, onSomePaths: true });
    });
}

/** Ordered ref pass (#802, extended #805 picks / #806 boolean + `if`): walks
 *  Ops top to bottom so a `ref` may only name a binding a PRECEDING Op
 *  declared. Reports dangling bindings, unknown property paths, family
 *  mismatches and duplicate binding names. Recurses into `if` branches
 *  (issue #806): a branch sees the bindings declared before the `if` (a CLONE,
 *  so a branch-local `bind` does not leak past the `if` — at runtime the branch
 *  may not run). Only inspects Ops whose shape already passed schema validation.
 *  Mutates `declared` in place with the top-level binds it encounters. */
function checkOpListRefs(
    effects: readonly unknown[],
    label: (i: number) => string,
    errors: string[],
    declared: Map<string, BindingKind>,
    eventScope: EventScope,
    removed: RemovedTargets,
    iterationCarry?: Map<string, BindingKind>,
    inheritedPublicZones?: {
        owners: ReadonlyMap<string, string>;
        zones: ReadonlyMap<string, "graveyard" | "exile">;
    }
): void {
    // CR 701.20a (issue #3205) — the binding names a PRECEDING `reveal` Op in
    // THIS op list showed to all players. It is what makes a
    // `choose-library-card` pick's candidate set public knowledge (CR 400.2 —
    // a library is a hidden zone "even if all the cards in one such zone happen
    // to be revealed", so the reveal, not the zone, is the authority), and the
    // projection exposes exactly that set to the chooser. Deliberately scoped
    // to this list, not inherited into or out of an `if`/`forEach` body: a
    // reveal that may not have run cannot be relied on to have made anything
    // public, so a nested scope starts with an empty set and fails closed.
    // Keyed by binding name, valued by the reveal's own AUDIENCE-defining
    // player ref, serialized. Who the reveal names matters: `reveal` scans
    // THAT player's zones, so a reveal aimed at the opponent grants nothing
    // about the controller's library. A set of names alone would let a script
    // satisfy this check with a reveal that made nothing public — which, since
    // the wire exposure is driven by the pick's `candidateIds` and never by
    // `knownTo`, would be the whole leak.
    const revealedBindings = new Map<string, string>();
    // CR 701.20e (issue #11071) — the PRIVATE sibling: a window a preceding
    // `libraryLook { action: "look", bind }` showed to its library's OWNER
    // alone. Keyed by binding name, valued by that owner's serialized ref. It
    // makes the set known to ONE player, so a `choose-library-card` pick may
    // name it only when that player is both the chooser and the zone owner —
    // a foreign chooser never saw it and still needs a CR 701.20a reveal.
    // Same list scoping as `revealedBindings`.
    const lookedBindings = new Map<string, string>();
    // issue #2600 — the same idea for a PUBLIC-zone bound set, where the
    // question is not "was it revealed" but "whose zone are those cards in".
    // Keyed by binding name, valued by the SERIALIZED player ref whose zone the
    // binding's members were put in: a `mill { player: { target: 0 } }` fills
    // the TARGET's graveyard, so a pick reading it must be aimed at that same
    // player's graveyard or it intersects with nothing and the card silently
    // does half its text. Membership is also the ALLOW-LIST of producers: a
    // picks binding this pass never saw (a `nameCard` bind stores a card NAME,
    // not an instance id, and is family-indistinguishable) can never be a
    // candidate source. Same list scoping as `revealedBindings` above.
    // An `if` branch INHERITS the enclosing list's sets (a clone): unlike a
    // reveal, a public-zone set is a fact about where the bound cards ARE —
    // a binding the enclosing Op never captured is empty at runtime and the
    // pick finds nothing (Portent of Calamity: "if you exiled four or more
    // cards this way, you may cast a spell from among the exiled cards").
    const publicZoneBindings = new Map<string, string>(
        inheritedPublicZones?.owners
    );
    // Which public ZONE a `publicZoneBindings` set sits in, recorded only
    // where the destination is certain: an exile set read by a graveyard
    // pick intersects with nothing (the zone-owner mismatch's silent
    // half-effect). A move INTO a graveyard is not recorded — a CR 614.1a
    // replacement can send it to exile instead (a mill read by an exile pick
    // stays legal).
    const publicZoneBindingZones = new Map<string, "graveyard" | "exile">(
        inheritedPublicZones?.zones
    );
    // CR 402.3 / 701.20a (issue #2150) — whose HAND this list has already
    // revealed, serialized exactly as `revealedBindings` serializes a reveal's
    // player ref. A filtered hand `count` reads characteristics of cards in a
    // zone CR 402.3 forbids the counting player from looking at, so it is
    // legal only over a hand a PRECEDING `reveal { player, zone: "hand" }` in
    // this same list made public — Darigaaz, the Igniter's "that player
    // reveals their hand and Darigaaz deals damage … equal to the number of
    // cards of that color revealed this way". Same list scoping as the two
    // maps above and for the same reason: a reveal inside an `if`/`forEach`
    // body may not have run, so a nested scope starts empty and fails closed.
    // The UNFILTERED hand count needs nothing — its cardinality is public
    // information every player may count (CR 402.3).
    const revealedHands = new Set<string>();
    effects.forEach((raw, i) => {
        if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
            return;
        }
        const entry = raw as Record<string, unknown>;
        const at = label(i);
        const uses: RefUse[] = [];
        const entries2 = Object.entries(entry);
        for (let i2 = 0; i2 < entries2.length; i2++) {
            const [k, v] = entries2[i2];
            // `predicate`, `then`, `else` (if, #806) and `effects` (forEach /
            // delayedTrigger — the body is walked in its own scope below) are
            // handled explicitly; `select` (forEach) is walked below in the
            // OUTER scope so its `controller` ref resolves there but `$each`
            // is not yet visible; `capture` / `targetPlayer` (delayedTrigger,
            // ADR 0048) are checked explicitly below in the OUTER scope.
            // `objects` (divideIntoPiles, ADR 0053) is walked below in the
            // OUTER scope like `select`; `chosenEffect` / `otherEffect`
            // (divideIntoPiles) are walked in their own CLONED scopes below,
            // like `then`/`else`. `op` / `bind` never carry refs. `token`
            // (`createToken`, issue #1191) is MOSTLY skipped here: a token's
            // `activatedAbilities[].effects` is an independently-scoped script
            // (its own fresh `$source` = the token once created, no visibility
            // into this outer scope's binds) — `validateEffectOpList`'s
            // nested-`createToken` pass validates it in isolation instead, so
            // walking it here would check refs against the WRONG scope. The
            // ONE exception (issue #1210) is `token.entersWith.counters[].count`
            // — evaluated in THIS outer scope at token-creation time (same
            // scope `count`/`controller` already resolve in, e.g. Sunfall's
            // "Incubate X, where X is the number of creatures exiled this
            // way" binds X from an earlier Op in the SAME script), so it is
            // walked explicitly below rather than through the generic
            // recursion (which would otherwise also descend into
            // `activatedAbilities`).
            if (
                k === "op" ||
                k === "bind" ||
                k === "predicate" ||
                k === "then" ||
                k === "else" ||
                k === "effects" ||
                k === "modes" ||
                k === "win" ||
                k === "loss" ||
                k === "select" ||
                k === "capture" ||
                k === "targetPlayer" ||
                k === "watch" ||
                k === "objects" ||
                k === "chosenEffect" ||
                k === "otherEffect" ||
                // `preventDamage.whenPrevented` (CR 603.7b) — a delayed
                // trigger body, walked in its own fresh scope below.
                k === "whenPrevented" ||
                // `choice.candidates` on a `choose-library-card` pick
                // (issue #3205) or on a PUBLIC-ZONE pick (issue #2600,
                // graveyard/exile) — the `candidates` shapes that are NOT a
                // list of `EffectObjectSelector`s. Neither a revealed library
                // card nor a graveyard/exile card is a battlefield object, so
                // each entry is a bare PICKS ref naming an earlier Op's bind;
                // the generic collector below tags every `candidates` entry as
                // an OBJECT position (Barrin's Spite, which is the other
                // shape). Checked instead by the dedicated passes further
                // down, which enforce the picks family — and, for the library
                // shape only, the CR 701.20a reveal the object position knows
                // nothing about.
                (k === "candidates" &&
                    entry.op === "choice" &&
                    (entry.kind === "choose-library-card" ||
                        entry.zone === "graveyard" ||
                        entry.zone === "exile"))
            ) {
                continue;
            }
            if (k === "token") {
                const token = v as {
                    entersWith?: unknown;
                    power?: unknown;
                    toughness?: unknown;
                } | null;
                if (token && typeof token === "object") {
                    collectRefUses(token.entersWith, "entersWith", uses);
                    // CR 208.2 (issue #2384) — `token.power` / `token.toughness`
                    // are `EffectValue`s evaluated in THIS outer scope at
                    // token-creation time, exactly like
                    // `entersWith.counters[].count` above (and unlike the
                    // token's independently-scoped ability bodies), so a
                    // dangling ref in an X/X token's size must be caught here.
                    collectRefUses(token.power, "power", uses);
                    collectRefUses(token.toughness, "toughness", uses);
                }
                continue;
            }
            // CR 611.2c — an INDEFINITE activated-ability grant to a card an
            // earlier Op bound as PICKS ("exile cards … until you exile a
            // nonland card. That nonland card gains '…'", Q, Stacking the
            // Deck): the card sits in exile, never on a battlefield, so its
            // `target` names a picks binding and reads as one. A snapshot
            // (`$each`, an `exile` Op's `bind`) keeps the object position.
            if (
                entry.op === "grantAbility" &&
                k === "target" &&
                "grantedActivatedId" in entry &&
                !("duration" in entry) &&
                typeof (v as { ref?: unknown } | null)?.ref === "string" &&
                declared.get((v as { ref: string }).ref) === "picks"
            ) {
                collectRefUses(v, "card", uses);
                continue;
            }
            // `counter.target` (issue #3206) accepts EITHER an announced slot
            // (`{ target: n }`, which carries no ref and collects nothing) or
            // an `$event` STACK-OBJECT ref. Routed under a synthetic key so the
            // position check can tell it apart from every other `target` — all
            // of which mean a battlefield object, resolved by a different
            // function with a different presence recheck.
            if (
                (entry.op === "counter" || entry.op === "copySpell") &&
                k === "target"
            ) {
                collectRefUses(v, "counterTarget", uses);
                continue;
            }
            // CR 609.7a (issue #5601) — `preventDamage`'s `"next-from-source"`
            // reads `source` as a bare PICKS ref: the `pick-source` choice's
            // binding, read raw because it may name a spell on the stack. Every
            // other mode's `source` is a battlefield object selector.
            if (
                entry.op === "preventDamage" &&
                (entry.mode === "next-from-source" ||
                    entry.mode === "all-from-chosen-source") &&
                k === "source"
            ) {
                collectRefUses(v, "picks", uses);
                continue;
            }
            // `grantFlashback.card` is a `forEach` member's `$each` snapshot (the
            // mass form), an object-position ref — not the picks ref the bare
            // key `card` means on `grantCastFromExile`.
            if (entry.op === "grantFlashback" && k === "card") {
                collectRefUses(v, "target", uses);
                continue;
            }
            // `grantCastFromGraveyard.card` takes that member too; any other
            // ref there is the picks ref the bare key `card` means.
            if (
                entry.op === "grantCastFromGraveyard" &&
                k === "card" &&
                isEachRef(v)
            ) {
                collectRefUses(v, "target", uses);
                continue;
            }
            // CR 400.7e (issue #4127) — `moveZone.target` may name the card a
            // zone change put into a graveyard (`$event.card`); tag the object
            // refs collected there so `checkEventRef` admits that family HERE
            // and nowhere else.
            // CR 112.1 — `moveSpellFromStack.target` reads a stack sweep's
            // `$each`; tag it so only that family is admitted there.
            if (entry.op === "moveSpellFromStack" && k === "target") {
                const from = uses.length;
                collectRefUses(v, k, uses);
                for (let i = from; i < uses.length; i++) {
                    if (uses[i]!.kind === "object")
                        uses[i] = { ...uses[i]!, spellPosition: true };
                }
                continue;
            }
            if (entry.op === "moveZone" && k === "target") {
                const from = uses.length;
                collectRefUses(v, k, uses);
                for (let i = from; i < uses.length; i++) {
                    if (uses[i]!.kind === "object")
                        uses[i] = { ...uses[i]!, graveyardCardPosition: true };
                }
                continue;
            }
            collectRefUses(v, k, uses);
        }
        // `if` predicate refs (issue #806) — boolean bindings + comparison
        // numeric refs, resolved against the bindings declared BEFORE the `if`.
        if (entry.op === "if") {
            collectPredicateRefUses(entry.predicate, uses);
        }
        // forEach selector refs (issue #807): its `controller` / `owner`
        // player refs are resolved in the OUTER scope — `$each` is not visible in the selector.
        if (entry.op === "forEach") {
            const select = entry.select;
            if (select && typeof select === "object") {
                const s = select as Record<string, unknown>;
                collectRefUses(s.controller, "controller", uses);
                collectRefUses(s.owner, "owner", uses);
                // `times` (issue #1368): the count is read ONCE, at construct
                // entry, in the OUTER scope — a numeric binding made before
                // the forEach (`counters`' `bindCount`).
                if (s.set === "times") collectRefUses(s.count, "count", uses);
                // `bound` (ADR 0049, issue #866; widened issue #1284): the
                // iterated ref must name a LIST binding (a delayedTrigger/
                // divideIntoPiles list-valued capture) OR a PICKS binding (a
                // `choice` Op's `bind`) — both are the identical `string[]`
                // runtime storage (`readBinding`/`recallChoice`), distinguished
                // only by provenance; `execForEach`'s per-member `$each`
                // snapshot binding is unaffected either way (it snapshots the
                // member id off `readBinding`'s array regardless of which
                // family produced it). The family is checked here directly —
                // it is not a scalar ref position `checkRefUse` handles.
                if (s.set === "bound" && typeof s.ref === "string") {
                    const family = declared.get(s.ref);
                    if (family === undefined) {
                        errors.push(
                            `${at}: forEach { set: "bound" } ref "${s.ref}" references undefined binding — no earlier Op binds it (a bound-set ref names a delayedTrigger list-valued capture or a choice Op's picks, ADR 0049 / issue #1284)`
                        );
                    } else if (family !== "list" && family !== "picks") {
                        errors.push(
                            `${at}: forEach { set: "bound" } ref "${s.ref}" names a ${family} binding — a bound set iterates a list binding (a delayedTrigger list-valued capture) or a picks binding (a choice Op's bind), ADR 0049 / issue #1284`
                        );
                    }
                }
            }
        }
        // divideIntoPiles object-set selector refs (ADR 0053, pile division):
        // its `controller` (permanents/graveyard variant) / `player`
        // (library-top variant) player ref is resolved in the OUTER scope —
        // mirrors forEach's `select.controller` handling exactly.
        if (entry.op === "divideIntoPiles") {
            const objects = entry.objects;
            if (objects && typeof objects === "object") {
                const o = objects as Record<string, unknown>;
                collectRefUses(o.controller, "controller", uses);
                collectRefUses(o.player, "player", uses);
            }
        }
        // delayedTrigger (CR 603.7, ADR 0048): capture sources and the
        // `targetPlayer` selector resolve at SCHEDULING time, in the OUTER
        // scope (the body's own fire-time scope is walked below).
        // reflexiveTrigger (CR 603.12) resolves its capture sources in the
        // SAME outer scope, at the moment the Op executes.
        // grantAbility (CR 611.2c, issue #3379) resolves its capture at this
        // resolution, in the same outer scope, exactly like delayedTrigger.
        if (entry.op === "grantAbility" && entry.capture) {
            const entries3 = Object.entries(entry.capture as object);
            for (let i2 = 0; i2 < entries3.length; i2++) {
                const [name, src] = entries3[i2];
                checkCaptureSource(name, src, declared, at, errors, eventScope);
            }
        }
        if (entry.op === "delayedTrigger" || entry.op === "reflexiveTrigger") {
            const capture = entry.capture;
            if (capture && typeof capture === "object") {
                const entries3 = Object.entries(capture);
                for (let i2 = 0; i2 < entries3.length; i2++) {
                    const [name, src] = entries3[i2];
                    checkCaptureSource(
                        name,
                        src,
                        declared,
                        at,
                        errors,
                        eventScope,
                        entry.op === "reflexiveTrigger"
                    );
                }
            }
            if (entry.op === "reflexiveTrigger") {
                // CR 608.2h — read as the ability is created, in this scope.
                collectRefUses(
                    entry.targetManaValueAtMost,
                    "targetManaValueAtMost",
                    uses
                );
                const captured = Object.values(
                    (capture ?? {}) as Record<string, unknown>
                );
                for (let i2 = 0; i2 < captured.length; i2++)
                    if (isValueCaptureSource(captured[i2]))
                        collectRefUses(captured[i2], "value", uses);
            }
            if (entry.op === "delayedTrigger") {
                checkGraveyardCardCaptureReads(entry, at, errors, eventScope);
            }
            collectRefUses(entry.targetPlayer, "player", uses);
            // The leave-watch instance (issue #731) resolves at SCHEDULING time
            // in this same outer scope; its ref (e.g. `$source`) is an object
            // ref, so collect it under an object-family key hint ("target").
            collectRefUses(entry.watch, "target", uses);
        }
        for (let i2 = 0; i2 < uses.length; i2++) {
            const use = uses[i2];
            checkRefUse(use, declared, at, errors, eventScope);
        }
        // CR 608.2h (issue #2988) — the Op's reads of an announced Target are
        // checked against the removals BEFORE it; its own removal is recorded
        // after its nested lists are walked, below.
        checkRemovedTargetReads(entry, at, removed, errors);
        // CR 122.8 (issue #11428) — `{ departed: true }` names the object
        // whose departure fired this trigger, so every event in scope must be
        // a departure, and live (never a delayed body whose event is gone).
        if (
            ((entry.op === "moveCounters" &&
                isDepartedObjectSelector(entry.source)) ||
                readsDepartedCounters(entry)) &&
            (eventScope.inDelayedBody ||
                eventScope.eventTypes === undefined ||
                !eventScope.eventTypes.every(
                    (t) => t === "PERMANENT_LEFT" || t === "CREATURE_DIED"
                ))
        ) {
            errors.push(
                `${at}: { departed: true } reads the object whose departure fired this trigger, which needs a PERMANENT_LEFT / CREATURE_DIED event in scope`
            );
        }

        // Removals made by this Op's nested lists, each walked with its own
        // clone so a sibling branch never sees another's (issue #2988).
        const nestedRemovals: RemovedTargets[] = [];

        // Recurse into branches with a CLONED scope (branch-local binds do not
        // escape the branch — CR: the branch may not execute).
        if (entry.op === "if") {
            const keyList = ["then", "else"] as const;
            for (let i2 = 0; i2 < keyList.length; i2++) {
                const key = keyList[i2];
                const branch = entry[key];
                if (Array.isArray(branch)) {
                    const branchRemoved = new Map(removed);
                    const branchScope = new Map(declared);
                    checkOpListRefs(
                        branch,
                        (j) => `${at}: ${key}[${j}]`,
                        errors,
                        branchScope,
                        eventScope,
                        branchRemoved,
                        iterationCarry,
                        {
                            owners: publicZoneBindings,
                            zones: publicZoneBindingZones,
                        }
                    );
                    nestedRemovals.push(branchRemoved);
                    // A branch bind inside a `forEach` body is one more
                    // iteration-scoped capture: past the construct it joins
                    // the body's own binds (below), and an iteration whose
                    // branch did not run simply captured nothing — the same
                    // empty capture as a `revealUntilMatch` with no match.
                    if (iterationCarry) {
                        branchScope.forEach((family, name) => {
                            if (
                                !declared.has(name) &&
                                !iterationCarry.has(name)
                            )
                                iterationCarry.set(name, family);
                        });
                    }
                }
            }
        }

        // Recurse into each `optionChoice` mode with a CLONED scope (issue
        // #849): a mode sees the bindings declared BEFORE the optionChoice, but
        // a mode-local `bind` does not leak past it (only one mode runs — like
        // an `if` branch, CR 700.2).
        if (entry.op === "optionChoice" && Array.isArray(entry.modes)) {
            entry.modes.forEach((mode, m) => {
                const effects = (mode as { effects?: unknown })?.effects;
                if (Array.isArray(effects)) {
                    const modeRemoved = new Map(removed);
                    checkOpListRefs(
                        effects,
                        (j) => `${at}: modes[${m}].effects[${j}]`,
                        errors,
                        new Map(declared),
                        eventScope,
                        modeRemoved
                    );
                    nestedRemovals.push(modeRemoved);
                }
            });
        }

        // Recurse into each `coinFlip` branch with a CLONED
        // scope (issue #851): a branch sees the bindings declared
        // BEFORE the flip, but a branch-local `bind` does not leak past it
        // (only one branch runs — like an `if` branch / optionChoice mode,
        // CR 705).
        if (entry.op === "coinFlip") {
            const keyList2 = ["win", "loss"] as const;
            for (let i2 = 0; i2 < keyList2.length; i2++) {
                const key = keyList2[i2];
                const branch = entry[key] as { effects?: unknown } | undefined;
                if (branch && Array.isArray(branch.effects)) {
                    const branchRemoved = new Map(removed);
                    checkOpListRefs(
                        branch.effects,
                        (j) => `${at}: ${key}.effects[${j}]`,
                        errors,
                        new Map(declared),
                        eventScope,
                        branchRemoved
                    );
                    nestedRemovals.push(branchRemoved);
                }
            }
        }

        // Recurse into the forEach body (issue #807) with a CLONED scope that
        // additionally declares `$each` — its family follows the selector (a
        // players member is a player id, a permanents member is a snapshot, an
        // announced target a snapshot that may be a player, CR 115.4).
        // Body-local binds live in the clone, so they never leak past the
        // construct (they are iteration-scoped at runtime); outer bindings
        // stay readable (the clone carries them).
        if (entry.op === "forEach" && Array.isArray(entry.effects)) {
            const bodyScope = new Map(declared);
            const select = entry.select as Record<string, unknown> | null;
            // CR 508.3b — "those creatures" names the attackers of the firing
            // declaration, so that declaration must be the only event in scope
            // (never a delayed body whose event is gone, nor an "attacks or
            // blocks" head that may fire on a block).
            if (
                select?.set === "eventAttackers" &&
                (eventScope.inDelayedBody ||
                    eventScope.eventTypes === undefined ||
                    !eventScope.eventTypes.every(
                        (t) => t === "ATTACKERS_DECLARED"
                    ))
            ) {
                errors.push(
                    `${at}: { set: "eventAttackers" } reads the firing ATTACKERS_DECLARED, which is not the event in scope here`
                );
            }
            // issue #1368 — a `times` member is an iteration index, not an
            // object or a player: `$each` stays undeclared, so a body reading
            // it is rejected as an undefined binding.
            if (select?.set !== "times") {
                bodyScope.set("$each", forEachMemberKind(select));
            }
            // forEach body stays in the SAME trigger scope — `$event` is still
            // legal inside a trigger's own forEach (ADR 0049).
            const bodyRemoved = new Map(removed);
            const bodyBranchCarry = new Map<string, BindingKind>();
            checkOpListRefs(
                entry.effects,
                (j) => `${at}: effects[${j}]`,
                errors,
                bodyScope,
                eventScope,
                bodyRemoved,
                bodyBranchCarry
            );
            nestedRemovals.push(bodyRemoved);
            bodyBranchCarry.forEach((family, name) => {
                if (!bodyScope.has(name)) bodyScope.set(name, family);
            });
            // CR 701.23h — the body's SNAPSHOT bindings stay invisible to
            // every single-object reader past the construct, but the set of
            // their per-iteration captures is readable by `boundCount` ("for
            // each creature exiled this way"): declared here as `iterated`,
            // which also makes the name unique against any later binding.
            // Issue #2608 — a body PICKS binding (card ids, no per-object
            // characteristics) reads past the construct as the UNION of every
            // iteration's picks: "each player exiles … until …. You may cast
            // … from among the nonland cards exiled this way" (Etali, Primal
            // Conqueror). Ids from many iterations are still one set of ids,
            // so it stays the `picks` family every picks position accepts.
            bodyScope.forEach((family, name) => {
                if (name === "$each" || declared.has(name)) return;
                if (family === "snapshot") declared.set(name, "iterated");
                if (family === "picks") declared.set(name, "picks");
            });
            // CR 400.7j — a sweep's `destroy.bindAll` reads past the
            // construct too, still a set of graveyard cards.
            const destroyed = destroyedCardSets(entry.effects);
            for (let j = 0; j < destroyed.length; j++) {
                publicZoneBindings.set(destroyed[j], ANY_ZONE_OWNER);
                publicZoneBindingZones.set(destroyed[j], "graveyard");
            }
        }

        // Recurse into the delayedTrigger body (ADR 0048) with a FRESH scope:
        // the body runs at FIRE time in a new environment whose ONLY initial
        // bindings are the capture keys — outer bindings ($source included)
        // are NOT visible. Family follows the fire-time re-binding rule
        // (`captureBindingKind`).
        if (entry.op === "delayedTrigger" && Array.isArray(entry.effects)) {
            const bodyScope = new Map<string, BindingKind>();
            const capture = entry.capture;
            if (capture && typeof capture === "object") {
                // A target slot that is ALSO this Op's `targetPlayer` is
                // provably a player: `delayedTrigger` refuses to schedule when
                // `targetPlayer` does not resolve to one (issue #3812 —
                // Suppress's "that player returns those cards").
                const tp = entry.targetPlayer as
                    | { target?: unknown }
                    | undefined;
                const playerSlot =
                    typeof tp === "object" && tp !== null
                        ? tp.target
                        : undefined;
                const entries4 = Object.entries(capture);
                for (let i2 = 0; i2 < entries4.length; i2++) {
                    const [name, src] = entries4[i2];
                    const slot =
                        typeof src === "object" && src !== null
                            ? (src as { target?: unknown }).target
                            : undefined;
                    bodyScope.set(
                        name,
                        typeof slot === "number" && slot === playerSlot
                            ? "player"
                            : captureBindingKind(
                                  src,
                                  declared,
                                  eventScope.eventTypes
                              )
                    );
                }
            }
            // "this-turn-creature-blocks" and
            // "until-next-turn-creature-attacks-you" are the
            // first two delayed timings whose firing event is still live at fire
            // time: each re-fires per its own combat event, and
            // `triggers.ts` threads that event onto the built StackItem
            // exactly like a normal triggered ability — so the body may read
            // `$event.<field>` directly (no capture needed). Every OTHER
            // timing's body runs at a phase boundary / after the watched
            // permanent already left, so `$event` stays illegal there (ADR
            // 0049) — `inDelayedBody` flips on for those.
            // "becomes-blocked-by" is the third: it fires per
            // BLOCKERS_CONFIRMED pair and threads that event the same way.
            // "this-turn-watched-creature-deals-combat-damage"
            // is the fourth: it fires per combat DAMAGE_DEALT event. The two
            // cast watches ("this-turn-next-instant-sorcery-cast",
            // "until-end-of-your-next-turn-spell-cast") thread their
            // SPELL_CAST, "dies" its CREATURE_DIED, and "this-turn-whenever"
            // whichever events its head listens to.
            const isAttackWatchBody =
                UNTIL_NEXT_TURN_ATTACK_WATCHES[
                    entry.timing as DelayedTriggerTiming
                ] !== undefined;
            const headEvents =
                entry.timing === "dies"
                    ? ["CREATURE_DIED"]
                    : entry.timing === "this-turn-whenever"
                      ? delayedHeadEvents(entry.head)
                      : null;
            const eventBody =
                headEvents !== null ||
                entry.timing === "this-turn-creature-blocks" ||
                entry.timing === "becomes-blocked-by" ||
                isAttackWatchBody ||
                entry.timing === "this-turn-next-instant-sorcery-cast" ||
                entry.timing === "until-end-of-your-next-turn-spell-cast" ||
                entry.timing ===
                    "this-turn-watched-creature-deals-combat-damage";
            const liveEventType = isAttackWatchBody
                ? "ATTACKERS_DECLARED"
                : entry.timing === "this-turn-next-instant-sorcery-cast" ||
                    entry.timing === "until-end-of-your-next-turn-spell-cast"
                  ? "SPELL_CAST"
                  : entry.timing ===
                      "this-turn-watched-creature-deals-combat-damage"
                    ? "DAMAGE_DEALT"
                    : "BLOCKERS_CONFIRMED";
            checkOpListRefs(
                entry.effects,
                (j) => `${at}: effects[${j}]`,
                errors,
                bodyScope,
                eventBody
                    ? {
                          eventTypes: headEvents ?? [liveEventType],
                          inDelayedBody: false,
                      }
                    : {
                          eventTypes: eventScope.eventTypes,
                          inDelayedBody: true,
                      },
                // A later resolution: nothing this script removed is known
                // there, and nothing it removes happens before this script's
                // remaining Ops.
                new Map()
            );
        }

        // Recurse into the reflexiveTrigger body (CR 603.12) with a FRESH
        // scope, exactly like the delayed body above — its ONLY initial
        // bindings are the capture keys. Two differences, both following from
        // "carried verbatim, resolved immediately":
        //   * family — a bare ref keeps its OUTER family (a picks binding is
        //     still picks inside the body, so `picksMatchFilter` on it type-
        //     checks), because nothing is flattened to an id on the way in;
        //   * `$event` — a reflexive ability triggers off the resolving
        //     effect's own action, not an event, so `$event` is illegal in
        //     the body (`inDelayedBody: true` enforces it).
        if (entry.op === "reflexiveTrigger" && Array.isArray(entry.effects)) {
            const bodyScope = new Map<string, BindingKind>();
            // CR 603.12 + CR 608.2h — the reflexive ability has the same
            // source as the ability that created it, and `runEffectScript`
            // seeds `$source` on its body; a spell site declares none.
            const sourceKind = declared.get("$source");
            if (sourceKind !== undefined) bodyScope.set("$source", sourceKind);
            const capture = entry.capture;
            if (capture && typeof capture === "object") {
                const entries5 = Object.entries(capture);
                for (let i2 = 0; i2 < entries5.length; i2++) {
                    const [name, src] = entries5[i2];
                    bodyScope.set(
                        name,
                        reflexiveCaptureBindingKind(src, declared)
                    );
                }
            }
            checkOpListRefs(
                entry.effects,
                (j) => `${at}: effects[${j}]`,
                errors,
                bodyScope,
                { eventTypes: eventScope.eventTypes, inDelayedBody: true },
                // CR 603.12 — its own stack object, with its own targets.
                new Map()
            );
        }

        // Recurse into `preventDamage`'s `whenPrevented` body (CR 603.7a /
        // 603.7b) with a FRESH, capture-free scope: it is a delayed trigger
        // created with the shield, run at fire time with no outer binding
        // visible. Its firing `DAMAGE_PREVENTED` event is still live then (it
        // fires per prevented event), so the body may read `$event.<field>`
        // off that event type alone — `$event.amount` is "that much".
        if (
            entry.op === "preventDamage" &&
            entry.whenPrevented !== null &&
            typeof entry.whenPrevented === "object" &&
            Array.isArray(
                (entry.whenPrevented as { effects?: unknown }).effects
            )
        ) {
            checkOpListRefs(
                (entry.whenPrevented as { effects: unknown[] }).effects,
                (j) => `${at}: whenPrevented.effects[${j}]`,
                errors,
                new Map<string, BindingKind>(),
                { eventTypes: ["DAMAGE_PREVENTED"], inDelayedBody: false },
                // A later resolution: nothing this script removed is known
                // there.
                new Map()
            );
        }

        // Recurse into `divideIntoPiles`'s `chosenEffect` / `otherEffect`
        // (ADR 0053, pile division) each with a CLONED scope that additionally
        // declares that branch's own pile binding (`chosenBind` in
        // `chosenEffect`'s scope, `otherBind` in `otherEffect`'s) as a LIST
        // family (ADR 0049) — a `forEach { set: "bound" }` reads it, or a
        // `moveZone { cards: <ref> }` consumes it directly. Each branch's
        // OWN pile binding is NOT visible in the OTHER branch (mirrors an
        // `if`/`optionChoice` branch's isolation): a card that destroys the
        // chosen pile has no business reading `otherBind`. Which field
        // scopes to which branch, and its family, is the schema's tag
        // (`bindingDeclaration(kind, scopedTo)`, issue #4451).
        const entries6 = bindingDeclarationsOf(entry.op);
        for (let i2 = 0; i2 < entries6.length; i2++) {
            const { field, binding, scopedTo } = entries6[i2];
            if (scopedTo === undefined) continue;
            const bindName = entry[field];
            const list = entry[scopedTo];
            if (typeof bindName !== "string" || !Array.isArray(list)) {
                continue;
            }
            if (declared.has(bindName)) {
                errors.push(
                    `${at}: "${field}" "${bindName}" re-declares an existing binding — binding names must be unique within a script`
                );
            }
            const bodyScope = new Map(declared);
            bodyScope.set(bindName, binding);
            const listRemoved = new Map(removed);
            checkOpListRefs(
                list,
                (j) => `${at}: ${scopedTo}[${j}]`,
                errors,
                bodyScope,
                eventScope,
                listRemoved
            );
            nestedRemovals.push(listRemoved);
        }
        for (let i2 = 0; i2 < nestedRemovals.length; i2++) {
            const nested = nestedRemovals[i2];
            mergeNestedRemovals(removed, nested);
        }
        recordTargetRemoval(entry, at, removed);

        // A binding becomes visible only AFTER its Op (snapshot ordering) and
        // must be unique within its scope (the persisted store keys by name).
        // `$each` is reserved for the forEach construct (issue #807) — an Op
        // may not bind it. Every field the Op's schema tags as a binding
        // declaration declares one, in the family its tag names (issue
        // #4451): `bind`, and the second family some Ops also declare under a
        // field of its own (`choice.bindOther`, `mill.bindAll`,
        // `moveZone.bindCount`, `coinFlipSeries`'s three counts, …).
        const newlyDeclared = declareOpBindings(entry, at, declared, errors);
        // CR 701.17 — a mill fills the milled PLAYER's graveyard, so
        // `mill.bindAll` (issue #2600) is a public-zone set.
        if (
            entry.op === "mill" &&
            typeof entry.bindAll === "string" &&
            entry.bindAll !== entry.bind &&
            newlyDeclared.has(entry.bindAll)
        ) {
            publicZoneBindings.set(
                entry.bindAll,
                JSON.stringify(entry.player ?? null)
            );
        }
        // CR 701.8a — a destroy puts each card into ITS OWNER's graveyard:
        // `destroy.bindAll` holds only cards that arrived in one.
        if (
            entry.op === "destroy" &&
            typeof entry.bindAll === "string" &&
            newlyDeclared.has(entry.bindAll)
        ) {
            publicZoneBindings.set(entry.bindAll, ANY_ZONE_OWNER);
            publicZoneBindingZones.set(entry.bindAll, "graveyard");
        }
        // CR 406.3 — a FACE-UP `exileTopOfLibrary` puts the exiled cards in
        // the exiled player's exile, an open zone: its `bindAll` is a
        // public-zone set exactly as a mill's is. A face-down exile is not.
        if (
            entry.op === "exileTopOfLibrary" &&
            typeof entry.bindAll === "string" &&
            entry.faceDown !== true &&
            newlyDeclared.has(entry.bindAll)
        ) {
            publicZoneBindings.set(
                entry.bindAll,
                JSON.stringify(entry.player ?? null)
            );
            publicZoneBindingZones.set(entry.bindAll, "exile");
        }
        // CR 400.2 — `revealAndCategorize { keepTo: "exile", bind }` puts the
        // kept cards in the player's exile, an open zone: its `bind` is a
        // public-zone set ("cast a spell from among the exiled cards").
        if (
            entry.op === "revealAndCategorize" &&
            entry.keepTo === "exile" &&
            typeof entry.bind === "string" &&
            newlyDeclared.has(entry.bind)
        ) {
            publicZoneBindings.set(
                entry.bind,
                JSON.stringify(entry.player ?? null)
            );
            publicZoneBindingZones.set(entry.bind, "exile");
        }
        // CR 400.2 — a `moveZone` of a bound picks set into a graveyard or
        // exile makes THAT binding a public-zone set: the cards it names now
        // sit in `player`'s copy of the destination ("exiles a card at random
        // from their hand … cast a spell from among cards exiled this way").
        // The ref must already be a picks binding; a snapshot never is.
        if (
            entry.op === "moveZone" &&
            (entry.to === "graveyard" || entry.to === "exile") &&
            entry.faceDown !== true &&
            typeof entry.cards === "object" &&
            entry.cards !== null &&
            typeof (entry.cards as { ref?: unknown }).ref === "string" &&
            declared.get((entry.cards as { ref: string }).ref) === "picks"
        ) {
            publicZoneBindings.set(
                (entry.cards as { ref: string }).ref,
                JSON.stringify(entry.player ?? null)
            );
            if (entry.to === "exile") {
                publicZoneBindingZones.set(
                    (entry.cards as { ref: string }).ref,
                    "exile"
                );
            }
        }

        // CR 608.2h (issue #2384) — `captureBinding.ref` is a BARE binding
        // name held as a plain string (not a `{ ref }` object), so the generic
        // `collectRefUses` walk above cannot see it. Recorded here as an OBJECT
        // position: it must name a snapshot binding an EARLIER Op in this same
        // script bound, which is exactly what an object position enforces.
        if (entry.op === "captureBinding" && typeof entry.ref === "string") {
            checkRefUse(
                { ref: entry.ref, kind: "object" },
                declared,
                at,
                errors,
                eventScope
            );
        }

        // CR 402.3 / 701.20a (issue #2150) — a FILTERED hand count is legal
        // only over a hand a PRECEDING `reveal { player, zone: "hand" }` in
        // this same list made public. Checked BEFORE this entry's own reveal
        // registration below, so "preceding" is literal: an Op cannot satisfy
        // the rule with its own reveal. The shape check in `isCountValue`
        // says the FIELD is legal; this says the READ is honest, which is
        // the half a shape checker structurally cannot see (it is handed one
        // value, never the list around it). Every count position is walked,
        // nested values included (`difference`, `scaled`, `divide`), because
        // the leak does not care which operand slot it hides in; the nested
        // Op-list keys are NOT walked here — each is re-entered by its own
        // `checkOpListRefs` call with a fresh, empty `revealedHands`.
        const specList = filteredHandCounts(entry);
        for (let i2 = 0; i2 < specList.length; i2++) {
            const spec = specList[i2];
            if (spec.controller === undefined) {
                // An all-players scope (`acrossAllPlayers` /
                // `smallestAcrossPlayers`) names no single hand, and `reveal`
                // takes exactly one `player`, so no script can make the set
                // this would read public. Refused rather than shipped
                // unreadable — no printed card asks for it.
                errors.push(
                    `${at}: a count { zone: "hand", filter } needs a "controller" — the all-players scopes name no single hand, and only a preceding reveal { player, zone: "hand" } (CR 701.20a) can make one public`
                );
                continue;
            }
            const owner = JSON.stringify(spec.controller);
            if (!revealedHands.has(owner)) {
                errors.push(
                    `${at}: a count { zone: "hand", filter } reads characteristics of cards in a hidden zone (CR 402.3) — a preceding reveal { player: ${owner}, zone: "hand" } in this same list is what makes them public (CR 701.20a). An UNFILTERED hand count needs no reveal: its size is public.`
                );
            }
        }

        // CR 701.20a (issue #3205) — record what THIS list has revealed, and
        // enforce that a `choose-library-card` pick names only revealed sets.
        // Runs AFTER the bind registration above so `declared` already carries
        // this Op's own binding, and BEFORE the next entry, so the ordering is
        // the same "a ref may only name a PRECEDING Op" rule the whole pass is
        // built on.
        if (entry.op === "reveal") {
            const cards = entry.cards as { ref?: unknown } | undefined;
            if (cards && typeof cards.ref === "string") {
                revealedBindings.set(
                    cards.ref,
                    JSON.stringify(entry.player ?? null)
                );
            }
            // issue #3808 — the WHOLE-LIBRARY reveal registers its OWN
            // binding: the set it made public is the set it bound, so the
            // CR 701.20a invariant a `choose-library-card` pick rests on is
            // true by construction rather than by the author remembering to
            // pair a `reveal { cards }` with the right binding. Guided
            // Passage's opponent picks from the library it was shown.
            if (entry.zone === "library" && typeof entry.bind === "string") {
                revealedBindings.set(
                    entry.bind,
                    JSON.stringify(entry.player ?? null)
                );
            }
            // issue #2150 — the whole-HAND reveal makes that player's hand
            // public (CR 701.20a), which is what a filtered hand `count` in a
            // LATER Op of this same list is allowed to read.
            // A RANDOM reveal shows ONE card (its own `bind` names it), never
            // the hand: the rest stays hidden (CR 402.3).
            if (entry.zone === "hand" && !("random" in entry)) {
                revealedHands.add(JSON.stringify(entry.player ?? null));
            }
        }
        if (
            entry.op === "libraryLook" &&
            entry.action === "look" &&
            typeof entry.bind === "string"
        ) {
            lookedBindings.set(
                entry.bind,
                JSON.stringify(entry.player ?? null)
            );
        }
        if (entry.op === "choice" && entry.kind === "choose-library-card") {
            const candidates = Array.isArray(entry.candidates)
                ? entry.candidates
                : [];
            for (let i2 = 0; i2 < candidates.length; i2++) {
                const selector = candidates[i2];
                const ref =
                    typeof selector === "object" &&
                    selector !== null &&
                    typeof (selector as { ref?: unknown }).ref === "string"
                        ? (selector as { ref: string }).ref
                        : undefined;
                if (ref === undefined) {
                    errors.push(
                        `${at}: kind "choose-library-card" candidates must each be a bare binding ref — an announced target slot or a $event ref names a battlefield object, which no library pick can be about`
                    );
                    continue;
                }
                if (declared.get(ref) !== "picks") {
                    errors.push(
                        `${at}: kind "choose-library-card" candidate "${ref}" must name a picks binding an EARLIER Op in this list declared (a search-library choice's own bind)`
                    );
                    continue;
                }
                const zoneOwner = JSON.stringify(
                    entry.zoneOwnerId ?? entry.player ?? null
                );
                // CR 701.20e (issue #11071) — a window the zone's OWNER looked
                // at privately is known to them, so they may pick from it;
                // anyone else may not.
                const lookedBy = lookedBindings.get(ref);
                if (lookedBy !== undefined && !revealedBindings.has(ref)) {
                    if (
                        lookedBy !== zoneOwner ||
                        JSON.stringify(entry.player ?? null) !== lookedBy
                    ) {
                        errors.push(
                            `${at}: kind "choose-library-card" candidate "${ref}" is a window only its library's owner LOOKED at (CR 701.20e) — the pick's chooser and zone owner must both be that player; a foreign chooser needs a CR 701.20a reveal`
                        );
                    }
                    continue;
                }
                const revealedTo = revealedBindings.get(ref);
                if (revealedTo === undefined) {
                    errors.push(
                        `${at}: kind "choose-library-card" candidate "${ref}" was never revealed — CR 701.20a is what makes a hidden-zone candidate set public, so a preceding reveal { cards: { ref: "${ref}" } } in this same list is required`
                    );
                    continue;
                }
                // The reveal has to be of the LIBRARY BEING PICKED FROM. A
                // `reveal { player: <someone else> }` scans that player's own
                // zones and makes nothing public about this one, so accepting
                // it would let a script expose three of the zone owner's
                // library cards to a chooser they were never shown to.
                if (revealedTo !== zoneOwner) {
                    errors.push(
                        `${at}: kind "choose-library-card" candidate "${ref}" was revealed to a DIFFERENT player's zones than the one being picked from — CR 701.20a only makes public what the reveal actually showed, so the reveal's "player" must be the pick's zone owner`
                    );
                }
            }
        }

        // issue #2600 — the OTHER producer of a public-zone set: a `choice`
        // that picked from a graveyard/exile in the first place, whose picks
        // are by construction in `zoneOwnerId ?? player`'s copy of that zone
        // ("choose two cards in your graveyard … then choose one of THEM").
        // Registered after that Op's own candidate check below has run on it.
        if (
            entry.op === "choice" &&
            (entry.zone === "graveyard" || entry.zone === "exile") &&
            typeof entry.bind === "string"
        ) {
            publicZoneBindings.set(
                entry.bind,
                JSON.stringify(entry.zoneOwnerId ?? entry.player ?? null)
            );
            publicZoneBindingZones.set(entry.bind, entry.zone);
        }

        // CR 400.2 (issue #2600) — a PUBLIC-zone `candidates` set names cards
        // by BINDING, never by object selector: an announced target slot or an
        // `$event` ref means a battlefield object, and a graveyard/exile card
        // is not one. No reveal requirement, unlike the library shape right
        // above — the zone is already public; the binding is only saying WHICH
        // of its cards the pick may reach ("from among them").
        if (
            entry.op === "choice" &&
            (entry.zone === "graveyard" || entry.zone === "exile") &&
            Array.isArray(entry.candidates)
        ) {
            const selectorList = entry.candidates;
            for (let i2 = 0; i2 < selectorList.length; i2++) {
                const selector = selectorList[i2];
                const ref =
                    typeof selector === "object" &&
                    selector !== null &&
                    typeof (selector as { ref?: unknown }).ref === "string"
                        ? (selector as { ref: string }).ref
                        : undefined;
                if (ref === undefined) {
                    errors.push(
                        `${at}: zone "${entry.zone}" candidates must each be a bare binding ref — an announced target slot or a $event ref names a battlefield object, which no ${entry.zone} pick can be about`
                    );
                    continue;
                }
                if (declared.get(ref) !== "picks") {
                    errors.push(
                        `${at}: zone "${entry.zone}" candidate "${ref}" must name a picks binding an EARLIER Op in this list declared (a mill's bindAll, a choice's own bind) — that binding is what makes "from among them" mean the set this script created`
                    );
                    continue;
                }
                // This pass runs after the entry's own `bind` registration
                // (the ordering the library shape above documents), so the
                // ONE thing the family check cannot catch is a pick whose
                // candidate set is its own not-yet-made pick. Empty at
                // runtime — every candidate would drop and the choice would
                // silently find nothing — so reject it loudly instead.
                if (ref === entry.bind) {
                    errors.push(
                        `${at}: zone "${entry.zone}" candidate "${ref}" is this choice's OWN bind — a candidate set must be bound by an EARLIER Op, never by the pick it scopes`
                    );
                    continue;
                }
                // Whose zone the bound cards are actually IN. The library
                // sibling asks the same question about its reveal's audience;
                // here it is about the pile. A mismatch is not a leak — the
                // interpreter intersects with the pick's own zone and comes
                // up empty — it is the SILENT half-effect that intersection
                // produces: "target player mills three cards. You may put a
                // land card from among them into your hand" written with the
                // pick left defaulting to the controller's own graveyard
                // validates, resolves, and quietly does nothing.
                const boundZoneOwner = publicZoneBindings.get(ref);
                if (boundZoneOwner === undefined) {
                    errors.push(
                        `${at}: zone "${entry.zone}" candidate "${ref}" names a picks binding whose cards are not known to be in a public zone — only a mill's or destroy's bindAll or an earlier graveyard/exile choice's bind can source one (a nameCard bind, for instance, stores a card NAME and would match nothing)`
                    );
                    continue;
                }
                const boundZone = publicZoneBindingZones.get(ref);
                if (boundZone !== undefined && boundZone !== entry.zone) {
                    errors.push(
                        `${at}: zone "${entry.zone}" candidate "${ref}" holds cards in the ${boundZone}, not the ${entry.zone} being picked from — the two sets never intersect`
                    );
                    continue;
                }
                const pickZoneOwner = JSON.stringify(
                    entry.zoneOwnerId ?? entry.player ?? null
                );
                // A set spread over its cards' owners' graveyards has no one
                // zone to match: the pick's own graveyard IS the narrowing.
                if (
                    boundZoneOwner !== ANY_ZONE_OWNER &&
                    boundZoneOwner !== pickZoneOwner
                ) {
                    errors.push(
                        `${at}: zone "${entry.zone}" candidate "${ref}" holds cards in a DIFFERENT player's ${entry.zone} than the one being picked from — set the pick's "zoneOwnerId" to the player whose zone the binding filled, or the two sets never intersect`
                    );
                }
            }
        }
    });
}

/** Entry point for the ordered ref pass over a whole script (spell or ability
 *  site). Seeds the `$source` implicit binding (issue #803, a snapshot) and
 *  delegates to the recursive walker. */
function checkRefUses(
    effects: readonly unknown[],
    label: string,
    errors: string[],
    implicit: ReadonlySet<string>,
    triggerEventTypes: readonly string[] | undefined,
    seeded?: ReadonlyMap<string, BindingKind>
): void {
    const declared = new Map<string, BindingKind>();
    implicit.forEach((name) => {
        // CR 303.4 + CR 702.5d — an Aura enchants an object OR a player, so
        // `$host` reads as whichever it is attached to: the targets-set
        // family's "object or player" (`holdsSnapshot` keeps every object
        // read of it legal).
        declared.set(name, name === "$host" ? "target" : "snapshot");
    });
    seeded?.forEach((kind, name) => {
        declared.set(name, kind);
    });
    checkOpListRefs(
        effects,
        (i) => `${label}: effects[${i}]`,
        errors,
        declared,
        { eventTypes: triggerEventTypes, inDelayedBody: false },
        new Map()
    );
}

/** Validates one Op's shape/vocabulary/schema (steps 1, 2) and RECURSES into an
 *  `if` construct's branches (issue #806) and a `forEach` construct's body
 *  (issue #807) so a malformed nested Op is reported at its own path. Ref/
 *  binding and JSON-purity checks run once over the whole script in
 *  `validateEffectOpList`, not here. `inForEach` bans forEach nesting — one
 *  construct level per script (issue #807). */
function validateOpSchema(
    raw: unknown,
    at: string,
    errors: string[],
    inForEach = false,
    inDelayed: boolean | "may-schedule-one" = false
): void {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
        errors.push(`${at}: each Op must be a plain object`);
        return;
    }
    const entry = raw as Record<string, unknown>;
    if (typeof entry.op !== "string") {
        errors.push(`${at}: missing string "op" field`);
        return;
    }
    if (entry.op === "forEach" && inForEach) {
        errors.push(
            `${at}: forEach must not nest inside a forEach body — one construct level per script (issue #807)`
        );
        return;
    }
    // `"may-schedule-one"`: the body of a top-level delayed trigger that may
    // schedule ONE nested delayed trigger. A REPEATING timing's body runs once
    // per firing, each a fresh resolution (CR 603.7b), so it may — "Whenever
    // you attack this turn, create … Sacrifice them at the beginning of the
    // next end step" (Dalkovan Encampment). So may a dies watch's body (CR
    // 603.7a + CR 700.4): "When it dies this turn, return that card … at the
    // beginning of the next end step". So may an end-step body that returns a
    // card and links it to its source: "put that card onto the battlefield …
    // Sacrifice it when you lose control of this creature" (CR 603.7a).
    // Every other body stays one level.
    if (entry.op === "delayedTrigger" && inDelayed === true) {
        errors.push(
            `${at}: delayedTrigger must not nest inside a delayedTrigger body — one scheduling level per script (ADR 0048)`
        );
        return;
    }
    // CR 603.12 — a reflexive trigger's body is itself a fresh script run on
    // a separate stack object; nesting another deferred-body construct inside
    // it would compound capture scoping with no card needing it. `inDelayed`
    // covers BOTH deferred-body constructs (delayedTrigger / reflexiveTrigger)
    // — one deferral level per script, either kind.
    if (entry.op === "reflexiveTrigger" && inDelayed) {
        errors.push(
            `${at}: reflexiveTrigger must not nest inside a delayedTrigger / reflexiveTrigger body — one deferral level per script (CR 603.12)`
        );
        return;
    }
    if (!isRegisteredEffectOp(entry.op)) {
        errors.push(
            `${at}: unknown Op "${entry.op}" — not in EFFECT_OP_REGISTRY (mechanicsRegistry.ts)`
        );
        return;
    }
    const schema: OpSchema | undefined = (
        OP_SCHEMAS as Record<string, OpSchema>
    )[entry.op];
    if (!schema) {
        errors.push(
            `${at}: Op "${entry.op}" is registered but has no field schema — add it to OP_SCHEMAS`
        );
        return;
    }
    const optional = schema.optional ?? {};
    const entries2 = Object.entries(schema.required);
    for (let i = 0; i < entries2.length; i++) {
        const [field, check] = entries2[i];
        if (!(field in entry)) {
            errors.push(`${at}: Op "${entry.op}" missing field "${field}"`);
        } else if (!check(entry[field])) {
            errors.push(
                `${at}: Op "${entry.op}" field "${field}" has invalid value ${JSON.stringify(entry[field])}`
            );
        }
    }
    const entries3 = Object.entries(optional);
    for (let i = 0; i < entries3.length; i++) {
        const [field, check] = entries3[i];
        if (field in entry && !check(entry[field])) {
            errors.push(
                `${at}: Op "${entry.op}" field "${field}" has invalid value ${JSON.stringify(entry[field])}`
            );
        }
    }
    const fieldList = Object.keys(entry);
    for (let i = 0; i < fieldList.length; i++) {
        const field = fieldList[i];
        if (
            field !== "op" &&
            !(field in schema.required) &&
            !(field in optional)
        ) {
            errors.push(
                `${at}: Op "${entry.op}" has unknown field "${field}" — the grammar is frozen (ADR 0045)`
            );
        }
    }
    // Cross-field rules (e.g. choice's filter ⇒ battlefield zone).
    if (schema.check) {
        const errList = schema.check(entry);
        for (let i = 0; i < errList.length; i++) {
            const err = errList[i];
            errors.push(`${at}: Op "${entry.op}" ${err}`);
        }
    }
    // Recurse into `if` branches (issue #806) — each branch Op is validated at
    // its own path. Only when the branch shape passed (`isOpList`); a
    // non-array branch was already reported above. `inForEach` is threaded so
    // a forEach nested inside an `if` inside a forEach is still rejected.
    if (entry.op === "if") {
        const keyList = ["then", "else"] as const;
        for (let i = 0; i < keyList.length; i++) {
            const key = keyList[i];
            const branch = entry[key];
            if (Array.isArray(branch)) {
                branch.forEach((op, j) => {
                    validateOpSchema(
                        op,
                        `${at}: ${key}[${j}]`,
                        errors,
                        inForEach,
                        inDelayed
                    );
                });
            }
        }
    }
    // Recurse into each `optionChoice` mode's body (issue #849) — each mode is a
    // nested Op list validated at its own path, exactly like an `if` branch.
    // `inForEach` / `inDelayed` thread through so nesting bans still apply.
    if (entry.op === "optionChoice" && Array.isArray(entry.modes)) {
        entry.modes.forEach((mode, m) => {
            const effects = (mode as { effects?: unknown })?.effects;
            if (Array.isArray(effects)) {
                effects.forEach((op, j) => {
                    validateOpSchema(
                        op,
                        `${at}: modes[${m}].effects[${j}]`,
                        errors,
                        inForEach,
                        inDelayed
                    );
                });
            }
        });
    }
    // Recurse into each `coinFlip` branch's body (issue #851) — win / loss are nested Op lists validated at their own paths,
    // exactly like an optionChoice mode. `inForEach` / `inDelayed` thread
    // through so nesting bans still apply.
    if (entry.op === "coinFlip") {
        const keyList2 = ["win", "loss"] as const;
        for (let i = 0; i < keyList2.length; i++) {
            const key = keyList2[i];
            const branch = entry[key] as { effects?: unknown } | undefined;
            if (branch && Array.isArray(branch.effects)) {
                branch.effects.forEach((op, j) => {
                    validateOpSchema(
                        op,
                        `${at}: ${key}.effects[${j}]`,
                        errors,
                        inForEach,
                        inDelayed
                    );
                });
            }
        }
    }
    // Recurse into the `forEach` body (issue #807) — each body Op is validated
    // at its own path, with `inForEach` set so a nested forEach is rejected.
    if (entry.op === "forEach" && Array.isArray(entry.effects)) {
        entry.effects.forEach((op, j) => {
            validateOpSchema(
                op,
                `${at}: effects[${j}]`,
                errors,
                true,
                inDelayed
            );
        });
    }
    // Recurse into a `delayedTrigger` body (CR 603.7, ADR 0048) — a FRESH
    // script executed at fire time: `inForEach` resets (a body forEach is a
    // new script's single construct level) and `inDelayed` is set so a nested
    // delayedTrigger is rejected — save in the two bodies above that may
    // schedule one, and only at the top level.
    if (entry.op === "delayedTrigger" && Array.isArray(entry.effects)) {
        const nested =
            inDelayed === false &&
            (entry.timing === "this-turn-you-attack" ||
                entry.timing === "this-turn-whenever" ||
                entry.timing === "dies" ||
                entry.timing === "next-end-step")
                ? "may-schedule-one"
                : true;
        entry.effects.forEach((op, j) => {
            validateOpSchema(op, `${at}: effects[${j}]`, errors, false, nested);
        });
    }
    // Recurse into a `reflexiveTrigger` body (CR 603.12) — same contract as
    // the delayed body above: a FRESH script executed on its own stack
    // object, so `inForEach` resets and `inDelayed` is set (banning a nested
    // deferred-body construct of either kind).
    if (entry.op === "reflexiveTrigger" && Array.isArray(entry.effects)) {
        entry.effects.forEach((op, j) => {
            validateOpSchema(op, `${at}: effects[${j}]`, errors, false, true);
        });
    }
    // Recurse into `preventDamage`'s `whenPrevented` body (CR 603.7a) — the
    // body of a delayed trigger created with the shield, so the same contract
    // as a `delayedTrigger` body: a FRESH script, `inForEach` resets and
    // `inDelayed` is set (banning a nested deferred-body construct).
    if (entry.op === "preventDamage") {
        const body = (entry.whenPrevented as { effects?: unknown } | undefined)
            ?.effects;
        if (Array.isArray(body)) {
            if (inDelayed) {
                errors.push(
                    `${at}: preventDamage's whenPrevented must not nest inside a delayedTrigger / reflexiveTrigger body — one deferral level per script (CR 603.7a)`
                );
            }
            body.forEach((op, j) => {
                validateOpSchema(
                    op,
                    `${at}: whenPrevented.effects[${j}]`,
                    errors,
                    false,
                    true
                );
            });
        }
    }
    // Recurse into `divideIntoPiles`'s `chosenEffect` / `otherEffect` (ADR
    // 0053, pile division) — each is a nested Op list validated at its own
    // path, exactly like an `if` branch. `inForEach` / `inDelayed` thread
    // through UNCHANGED (not reset, not forced true): none of the six pile
    // cards nest `divideIntoPiles` inside a `forEach`, so this stays
    // unexercised in practice, but the same nesting bans apply if a future
    // card does.
    if (entry.op === "divideIntoPiles") {
        const keyList3 = ["chosenEffect", "otherEffect"] as const;
        for (let i = 0; i < keyList3.length; i++) {
            const key = keyList3[i];
            const list = entry[key];
            if (Array.isArray(list)) {
                list.forEach((op, j) => {
                    validateOpSchema(
                        op,
                        `${at}: ${key}[${j}]`,
                        errors,
                        inForEach,
                        inDelayed
                    );
                });
            }
        }
    }
}

/** Validates one `effects[]` Op list in isolation (steps 1, 2, 4, 5) — shape,
 *  vocabulary, ref/binding check and JSON purity. Site-agnostic: `implicit`
 *  carries the bindings the site provides for free (`$source` at ability
 *  sites, none at spell sites). Mutual-exclusivity (step 3) is the caller's
 *  job because the mutually-exclusive fields differ per site. */
/** Deep-scans an arbitrary (already-parsed) Op subtree for every `createToken`
 *  Op node, regardless of nesting depth (inside `if` branches, `forEach`
 *  bodies, `modes`, …) — issue #1191. Used to reach a token spec's
 *  `activatedAbilities[]`, which needs its OWN isolated validation pass (see
 *  the call site below): unlike every other nested Op list in the grammar
 *  (`if.then/else`, `forEach.effects`, `modes[].effects`), a token ability's
 *  `effects[]` does NOT share the outer script's binding scope — it runs
 *  later, at ability resolution, with a fresh `$source` (the token). */
function findCreateTokenOps(
    value: unknown,
    out: Record<string, unknown>[]
): void {
    if (value === null || typeof value !== "object") return;
    if (Array.isArray(value)) {
        for (let i = 0; i < value.length; i++) {
            const v = value[i];
            findCreateTokenOps(v, out);
        }
        return;
    }
    const obj = value as Record<string, unknown>;
    if (obj.op === "createToken") out.push(obj);
    const vList = Object.values(obj);
    for (let i = 0; i < vList.length; i++) {
        const v = vList[i];
        findCreateTokenOps(v, out);
    }
}

/** Deep-scans an arbitrary (already-parsed) Op subtree for every node whose
 *  `op` is a member of `names`, regardless of nesting depth — the same
 *  fully-generic walk as `findCreateTokenOps` above, parametrized. Used by
 *  the permanent-spell self-redirect gate (issue #1097) to catch `exileSelf`
 *  / `shuffleSelfIntoLibrary` wherever it appears in a script (top level, an
 *  `if` branch, a `forEach` body, …), not just at the top level. */
function findOpsWithNames(
    value: unknown,
    names: ReadonlySet<string>,
    out: Record<string, unknown>[]
): void {
    if (value === null || typeof value !== "object") return;
    if (Array.isArray(value)) {
        for (let i = 0; i < value.length; i++) {
            const v = value[i];
            findOpsWithNames(v, names, out);
        }
        return;
    }
    const obj = value as Record<string, unknown>;
    if (typeof obj.op === "string" && names.has(obj.op)) out.push(obj);
    const vList = Object.values(obj);
    for (let i = 0; i < vList.length; i++) {
        const v = vList[i];
        findOpsWithNames(v, names, out);
    }
}

/** The HIGHEST announced target slot (`{ target: n }`) referenced anywhere in
 *  an Op subtree, or -1 when none is. Deliberately structural, like
 *  `findOpsWithNames` above: it matches the `{ target: <int> }` selector shape
 *  wherever it appears — a top-level Op, an `if` branch, a `forEach` body, a
 *  predicate — without knowing which Ops carry selectors. */
function maxAnnouncedTargetSlot(value: unknown): number {
    if (value === null || typeof value !== "object") return -1;
    if (Array.isArray(value)) {
        return value.reduce<number>(
            (max, v) => Math.max(max, maxAnnouncedTargetSlot(v)),
            -1
        );
    }
    const obj = value as Record<string, unknown>;
    let max = -1;
    if (
        typeof obj.target === "number" &&
        Number.isInteger(obj.target) &&
        obj.target >= 0
    ) {
        max = obj.target;
    }
    const vList = Object.values(obj);
    for (let i = 0; i < vList.length; i++) {
        const v = vList[i];
        max = Math.max(max, maxAnnouncedTargetSlot(v));
    }
    return max;
}

/** How many targets a `TargetRequirement`-shaped literal GUARANTEES will be
 *  announced (CR 601.2c). A plain integer count is that count; a `{ min }`
 *  range guarantees only `min`; an `"X"` count guarantees nothing (X may be
 *  0). Undefined for an absent/unreadable requirement — the caller treats that
 *  as "guarantees nothing", which is the fail-CLOSED reading. */
function guaranteedTargetCount(requirement: unknown): number {
    if (typeof requirement !== "object" || requirement === null) return 0;
    const count = (requirement as Record<string, unknown>).count;
    if (typeof count === "number" && Number.isInteger(count) && count >= 0) {
        return count;
    }
    if (typeof count === "object" && count !== null) {
        const min = (count as Record<string, unknown>).min;
        if (typeof min === "number" && Number.isInteger(min) && min >= 0) {
            return min;
        }
    }
    // `"X"` (or anything unreadable) guarantees no slot at all.
    return 0;
}

/** `exileSelf` / `shuffleSelfIntoLibrary` (CR 608.2, issues #898 / #1097) both
 *  redirect the RESOLVING SPELL's own post-resolution destination — but only
 *  `finalizeSpellResolution`'s NON-permanent branch (`gre/state.ts`) ever
 *  reads either flag. A PERMANENT spell (Creature/Artifact/Enchantment/
 *  Planeswalker/Battle/Land, CR 300.1) resolves through the OTHER branch,
 *  which enters the permanent onto the battlefield and never looks at
 *  `exileOnResolve`/`shuffleIntoLibraryOnResolve` at all — the flag is set
 *  and then silently rides onto the resulting permanent, doing nothing. No
 *  shipped card hits this (both Ops are inherited from
 *  `shuffleSelfIntoLibrary`'s original instant/sorcery-only shape), but a
 *  future permanent card reaching for either Op would get a functional-
 *  looking no-op instead of a validation error — the same "ships
 *  functional-looking but is silently inert" class Guard A/B in
 *  `.claude/rules/gre-development.md` exist to catch for keywords/divergence
 *  markers. Caught here instead: a permanent card declaring either Op
 *  ANYWHERE in its spell-resolution `effects[]` is a static authoring error. */
const SELF_REDIRECT_OPS: ReadonlySet<string> = new Set([
    "exileSelf",
    "shuffleSelfIntoLibrary",
    "returnSelfToHand",
]);

/** The destinations `moveZone`'s announced-target executor CAN take a
 *  battlefield permanent to (`interpreter.ts`, the `target.type ===
 *  "permanent"` branch): the bounce to hand and the library insert
 *  (issue #1726). Every other destination from the battlefield is skipped
 *  there on purpose — exile and the graveyard have their own LTB-aware Ops
 *  (`exile`, CR 701.13a; `destroy` / `sacrifice`). */
const BATTLEFIELD_MOVE_ZONE_DESTINATIONS: ReadonlySet<string> = new Set([
    "hand",
    "library",
    "library-top",
]);

/** The requirement announced slot `slot` is chosen against (CR 601.2c): the
 *  primary group, then each `additionalTargetRequirements` entry, the picks
 *  concatenated in that order. With no additional group every slot is the
 *  primary's; across groups a slot maps only while each earlier group has a
 *  FIXED count (an integer, or `{ min, max }` with min = max) — a variable
 *  count shifts every later slot, so the mapping fails open (undefined). */
function requirementForSlot(
    primary: unknown,
    additional: unknown,
    slot: number
): unknown {
    if (!Array.isArray(additional) || additional.length === 0) return primary;
    const groups: unknown[] = [primary, ...additional].filter(
        (g) => g !== undefined
    );
    let start = 0;
    for (let i = 0; i < groups.length; i++) {
        const count = (groups[i] as { count?: unknown } | null)?.count;
        const range = count as { min?: unknown; max?: unknown } | null;
        const fixed =
            typeof count === "number"
                ? count
                : typeof range === "object" &&
                    range !== null &&
                    typeof range.max === "number" &&
                    range.min === range.max
                  ? range.max
                  : undefined;
        if (fixed === undefined) return undefined;
        if (slot < start + fixed) return groups[i];
        start += fixed;
    }
    return undefined;
}

/** Issue #10978 — a `moveZone { target: { target: n }, to }` whose slot is
 *  announced against a BATTLEFIELD requirement (no `zone: "graveyard"`, not a
 *  stack-spell target) and whose `to` is outside
 *  `BATTLEFIELD_MOVE_ZONE_DESTINATIONS` resolves to nothing: the executor's
 *  permanent branch skips it, so the rest of the script still runs and the
 *  card looks half-working (The Wandering Emperor's −2 gained 2 life and
 *  exiled nothing). An explicit `from` is the departed-object path and is not
 *  this shape. Fails open on an absent or unmappable requirement. */
function battlefieldMoveZoneSkipErrors(
    effects: unknown,
    host: {
        targetRequirement?: unknown;
        additionalTargetRequirements?: unknown;
    },
    label: string,
    errors: string[]
): void {
    const hits: Record<string, unknown>[] = [];
    findOpsWithNames(effects, new Set(["moveZone"]), hits);
    for (let i = 0; i < hits.length; i++) {
        const hit = hits[i];
        const target = hit.target as { target?: unknown } | null | undefined;
        const slot = target?.target;
        if (typeof slot !== "number" || "from" in hit) continue;
        if (BATTLEFIELD_MOVE_ZONE_DESTINATIONS.has(String(hit.to))) continue;
        const requirement = requirementForSlot(
            host.targetRequirement,
            host.additionalTargetRequirements,
            slot
        );
        if (requirement === null || typeof requirement !== "object") continue;
        const req = requirement as { zone?: unknown; type?: unknown };
        if (req.zone === "graveyard") continue;
        const types = Array.isArray(req.type) ? req.type : [req.type];
        if (types.some((t) => t === "spell" || t === "spell-or-permanent")) {
            continue;
        }
        errors.push(
            `${label}: moveZone { target: { target: ${slot} }, to: "${String(hit.to)}" } on a battlefield target is skipped by the executor (it moves a permanent only to hand or library) — use the exile / destroy / sacrifice Op instead`
        );
    }
    battlefieldRefMoveZoneErrors(effects, label, errors);
}

/** The Ops whose `bind` snapshots an object that is ON the battlefield once
 *  the Op is done: a created token, a token copy, a tapped / untapped
 *  permanent. A `moveZone` binds one only when it moves to the battlefield. */
const BATTLEFIELD_SNAPSHOT_BINDERS: ReadonlySet<string> = new Set([
    "createToken",
    "createTokenCopy",
    "tapUntap",
]);

/** The binding names an Effect Script declares over a battlefield
 *  permanent, statically: names are unique within a script, so one sweep
 *  of the whole tree is enough. */
function battlefieldSnapshotNames(effects: unknown): ReadonlySet<string> {
    const hits: Record<string, unknown>[] = [];
    findOpsWithNames(
        effects,
        new Set([...BATTLEFIELD_SNAPSHOT_BINDERS, "moveZone"]),
        hits
    );
    const names = new Set<string>();
    for (let i = 0; i < hits.length; i++) {
        const hit = hits[i];
        if (typeof hit.bind !== "string") continue;
        if (hit.op === "moveZone" && hit.to !== "battlefield") continue;
        names.add(hit.bind);
    }
    return names;
}

/** Every `moveZone` in the tree, each with whether a `$each` read at its
 *  position names a battlefield permanent (it sits in the body of a
 *  `forEach { set: "permanents" }`, the innermost such construct). */
function collectMoveZonesWithEachZone(
    value: unknown,
    eachOnBattlefield: boolean,
    out: { op: Record<string, unknown>; eachOnBattlefield: boolean }[]
): void {
    if (value === null || typeof value !== "object") return;
    if (Array.isArray(value)) {
        for (let i = 0; i < value.length; i++) {
            collectMoveZonesWithEachZone(value[i], eachOnBattlefield, out);
        }
        return;
    }
    const obj = value as Record<string, unknown>;
    if (obj.op === "moveZone") out.push({ op: obj, eachOnBattlefield });
    const keys = Object.keys(obj);
    for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        const select = obj.select as { set?: unknown } | undefined;
        const inBody = obj.op === "forEach" && key === "effects";
        collectMoveZonesWithEachZone(
            obj[key],
            inBody ? select?.set === "permanents" : eachOnBattlefield,
            out
        );
    }
}

/** Issue #11078 — the `ref` twin of the slot gate above: a `moveZone
 *  { target: { ref }, to: "graveyard" | "exile" }` with no `from`, whose ref
 *  is STATICALLY a battlefield permanent (a binding from
 *  `battlefieldSnapshotNames`, or a permanents-set `forEach`'s `$each`),
 *  reaches the same permanent branch and the same skip. Fails open on every
 *  ref whose zone the script does not fix: `$source` (a dies trigger's
 *  source sits in the graveyard), a targets-set `$each`, a `bind` of an Op
 *  whose object may have left. */
function battlefieldRefMoveZoneErrors(
    effects: unknown,
    label: string,
    errors: string[]
): void {
    const names = battlefieldSnapshotNames(effects);
    const hits: { op: Record<string, unknown>; eachOnBattlefield: boolean }[] =
        [];
    collectMoveZonesWithEachZone(effects, false, hits);
    for (let i = 0; i < hits.length; i++) {
        const { op, eachOnBattlefield } = hits[i];
        if ("from" in op) continue;
        if (op.to !== "graveyard" && op.to !== "exile") continue;
        const target = op.target as { ref?: unknown } | null | undefined;
        const ref = target?.ref;
        if (typeof ref !== "string") continue;
        const onBattlefield =
            ref === "$each" ? eachOnBattlefield : names.has(ref);
        if (!onBattlefield) continue;
        errors.push(
            `${label}: moveZone { target: { ref: "${ref}" }, to: "${String(op.to)}" } names a battlefield permanent and is skipped by the executor (it moves a permanent only to hand or library) — use the exile / destroy / sacrifice Op instead`
        );
    }
}

function validateEffectOpList(
    effects: unknown,
    label: string,
    implicit: ReadonlySet<string>,
    errors: string[],
    triggerEventTypes: readonly string[] | undefined,
    /** CR 611.2c (issue #3379) — bindings with a known family the site
     *  provides beyond `implicit`: a granted template's frozen payload. */
    seeded?: ReadonlyMap<string, BindingKind>
): void {
    if (!Array.isArray(effects)) {
        errors.push(`${label}: effects must be an array`);
        return;
    }
    if (effects.length === 0) {
        errors.push(`${label}: effects[] must not be empty`);
    }
    effects.forEach((raw, i) => {
        validateOpSchema(raw, `${label}: effects[${i}]`, errors);
    });

    // 5 — ordered ref / binding check (#802, extended for #806 predicates +
    // branches, #865 $event refs).
    checkRefUses(effects, label, errors, implicit, triggerEventTypes, seeded);

    // 5b — CR 701.44c/d (issue #2376) — `explore` inside a `forEach` body is
    // rejected, because that is the ONE shape that makes the two subrules the
    // Op does not implement reachable, and it would reach them WRONGLY:
    //  * 701.44d gives the controller of several simultaneously-exploring
    //    permanents the CHOICE of which explores first; `execForEach` iterates
    //    a frozen set in fixed order with no such choice.
    //  * 701.44c requires a permanent that has already LEFT the battlefield to
    //    explore off last known information; a frozen `forEach` member that
    //    left leaves `$each` uncaptured, so the Op skips ENTIRELY — no reveal,
    //    no land to hand.
    // Failing closed here is what makes the Op's own "explores exactly one
    // permanent" scope TRUE rather than aspirational: a future "each creature
    // you control explores" card gets a hard error and the 701.44d ordering
    // work it actually needs, instead of a functional-looking wrong answer.
    // Per `.claude/rules/gre-development.md` a mechanic ships WHOLE, so this
    // is deliberately an error and not a tracked divergence marker.
    const forEachOps: Record<string, unknown>[] = [];
    findOpsWithNames(effects, FOR_EACH_OP, forEachOps);
    for (let k = 0; k < forEachOps.length; k++) {
        const forEachOp = forEachOps[k];
        const nestedExplores: Record<string, unknown>[] = [];
        findOpsWithNames(forEachOp.effects, EXPLORE_OP, nestedExplores);
        if (nestedExplores.length > 0) {
            errors.push(
                `${label}: "explore" appears inside a forEach body — the Op implements CR 701.44a for exactly ONE permanent; several permanents exploring at once needs 701.44d's controller-ordered choice (and 701.44c's last-known-information explore for a member that has left), neither of which a frozen forEach walk provides`
            );
        }
    }

    // 4 — JSON purity (ADR 0046).
    const impurity = findImpurity(effects, `${label}: effects`);
    if (impurity) errors.push(impurity);

    // 6 — a `createToken` Op's token may carry `activatedAbilities[]` (issue
    // #1191, e.g. a Clue's "{2}, Sacrifice this token: Draw a card."). Each
    // such ability's `effects[]` is validated here as its OWN independently-
    // scoped script — fresh `ABILITY_BINDINGS` ($source only), no trigger
    // event (a token ability is never a triggered ability) — exactly the same
    // regime an ordinary card's activated ability gets via
    // `validateAbilityEffectScript`, just reached through the token spec
    // instead of `CardDefinition.activatedAbilities`.
    const nestedCreateTokenOps: Record<string, unknown>[] = [];
    findCreateTokenOps(effects, nestedCreateTokenOps);
    nestedCreateTokenOps.forEach((op) => {
        const token = op.token as Record<string, unknown> | undefined;
        const abilities = token?.activatedAbilities;
        if (!Array.isArray(abilities)) return;
        abilities.forEach((raw, j) => {
            const ability = raw as { id?: unknown; effects?: unknown };
            const abilityLabel = `${label}: createToken token.activatedAbilities[${j}] (id=${String(ability.id)})`;
            if (ability.effects !== undefined) {
                validateEffectOpList(
                    ability.effects,
                    abilityLabel,
                    ABILITY_BINDINGS,
                    errors,
                    undefined
                );
                // CR 601.2c (issue #2376) — a token ability may now DECLARE
                // targets (`targetRequirement` joined the allowlist for the Map
                // token), so for the first time its body's `{ target: n }`
                // slots mean something and can be WRONG. Nothing else relates
                // the two: `validateEffectOpList` above validates the body in
                // isolation and never sees the requirement. Unchecked, an
                // ability whose body reads slot 0 with no requirement (or a
                // count that guarantees no slot) validates clean and then
                // silently does NOTHING at runtime — `resolveObjectRef`
                // returns undefined and the Op skips — which is precisely the
                // "ships functional-looking but is inert" class this
                // restricted surface exists to prevent. Fail CLOSED: an
                // unreadable or absent requirement guarantees zero slots.
                const maxSlot = maxAnnouncedTargetSlot(ability.effects);
                const guaranteed = guaranteedTargetCount(
                    (raw as { targetRequirement?: unknown }).targetRequirement
                );
                if (maxSlot >= guaranteed) {
                    errors.push(
                        `${abilityLabel}: body references announced target slot ${maxSlot} but the ability's targetRequirement guarantees only ${guaranteed} target(s) — the slot would resolve to undefined and the Op would silently skip (CR 601.2c / 608.2b)`
                    );
                }
            }
        });
    });

    // 7 — a `createToken` Op's token may also carry `triggeredAbilities[]`
    // (issue #2364, the token's OWN printed trigger — CR 707.2). Same
    // independently-scoped-script treatment as `activatedAbilities` above,
    // fresh `ABILITY_BINDINGS` ($source = the token), EXCEPT `triggerEventType`
    // is threaded through as the descriptor's own `event` (not `undefined`)
    // so `$event.<field>` refs are legal at this site exactly like an
    // ordinary card's `TriggeredAbility.effects[]` gets via
    // `validateAbilityEffectScript`.
    nestedCreateTokenOps.forEach((op) => {
        const token = op.token as Record<string, unknown> | undefined;
        const triggeredAbilities = token?.triggeredAbilities;
        if (!Array.isArray(triggeredAbilities)) return;
        triggeredAbilities.forEach((raw, j) => {
            const ability = raw as {
                id?: unknown;
                event?: unknown;
                effects?: unknown;
            };
            const abilityLabel = `${label}: createToken token.triggeredAbilities[${j}] (id=${String(ability.id)})`;
            if (ability.effects !== undefined) {
                validateEffectOpList(
                    ability.effects,
                    abilityLabel,
                    ABILITY_BINDINGS,
                    errors,
                    eventTypeList(
                        typeof ability.event === "string"
                            ? ability.event
                            : undefined
                    )
                );
                // CR 601.2c / 603.3d — same slot-vs-requirement check as the
                // token's activated abilities above: a targeted token trigger
                // body reading `{ target: n }` needs a requirement guaranteeing
                // slot n, else the Op silently skips at runtime.
                const maxSlot = maxAnnouncedTargetSlot(ability.effects);
                const guaranteed = guaranteedTargetCount(
                    (raw as { targetRequirement?: unknown }).targetRequirement
                );
                if (maxSlot >= guaranteed) {
                    errors.push(
                        `${abilityLabel}: body references announced target slot ${maxSlot} but the trigger's targetRequirement guarantees only ${guaranteed} target(s) — the slot would resolve to undefined and the Op would silently skip (CR 601.2c / 608.2b)`
                    );
                }
            }
        });
    });
}

/** CR 611.2c (issue #3379) — the binding scope a granted template's frozen
 *  payload seeds; `undefined` when the template reads none. */
function payloadBindingScope(
    bindings: unknown
): ReadonlyMap<string, BindingKind> | undefined {
    if (typeof bindings !== "object" || bindings === null) return undefined;
    const scope = new Map<string, BindingKind>();
    const entries2 = Object.entries(bindings);
    for (let i = 0; i < entries2.length; i++) {
        const [name, kind] = entries2[i];
        if (kind === "player") scope.set(name, "player");
    }
    return scope.size > 0 ? scope : undefined;
}

/** CR 611.2c (issue #3379) — a `triggeredGrantTemplates[]` template that reads
 *  a frozen payload (`payloadBindings`) is granted only by a `grantAbility`
 *  whose `capture` supplies EVERY key, and never by a static `triggered-grant`
 *  (a static ability is not a resolution: nothing is frozen). Either miss
 *  would leave the granted ability reading an unbound key — failing closed at
 *  runtime by firing on no step, which this makes a definition error instead
 *  of a silently inert card. */
function grantPayloadErrors(
    def: EffectScriptHost,
    label: string,
    errors: string[]
): void {
    const templates = def.triggeredGrantTemplates ?? [];
    const keysOf = (id: unknown): readonly string[] => {
        const template = templates.find((t) => t.id === id);
        return Object.keys(template?.payloadBindings ?? {});
    };
    const sites: unknown[] = [
        def.effects,
        ...(def.modes ?? []).map((m) => m.effects),
        ...(def.triggeredAbilities ?? []).map((a) => a.effects),
        ...templates.map((a) => a.effects),
        ...(def.activatedAbilities ?? []).map((a) => a.effects),
    ];
    const grants: Record<string, unknown>[] = [];
    for (let i = 0; i < sites.length; i++) {
        findOpsWithNames(sites[i], GRANT_ABILITY_OP, grants);
    }
    for (let i = 0; i < grants.length; i++) {
        const grant = grants[i];
        const captured = new Set(
            Object.keys((grant.capture as object | undefined) ?? {})
        );
        const missing = keysOf(grant.grantedTriggeredId).filter(
            (key) => !captured.has(key)
        );
        if (missing.length > 0) {
            errors.push(
                `${label}: grantAbility grants "${String(grant.grantedTriggeredId)}", which reads ${missing.join(", ")} from its grant's frozen payload, but its capture does not supply ${missing.length === 1 ? "it" : "them"} (CR 611.2c) — the granted ability would fire on no step`
            );
        }
    }
    const statics = def.staticEffects ?? [];
    for (let i = 0; i < statics.length; i++) {
        const effect = statics[i];
        if (effect.kind !== "triggered-grant") continue;
        if (keysOf(effect.abilityId).length > 0) {
            errors.push(
                `${label}: static triggered-grant of "${effect.abilityId}", which reads a frozen payload — only a resolving grantAbility with a capture can freeze one (CR 611.2c)`
            );
        }
    }
}

/** Validates a card's SPELL-SITE Effect Script statically. Returns a list of
 *  human-readable errors — empty when the script is valid. A card without
 *  `effects[]` trivially passes (nothing to validate). */
export function validateEffectScript(def: EffectScriptHost): string[] {
    const errors: string[] = [];
    const label = `${def.name} (${def.id})`;

    // CR 611.2c (issue #3379) — every grant of a payload-reading template
    // supplies the payload. Checked before the `effects` early return: the
    // grant can sit on any of the card's ability sites.
    grantPayloadErrors(def, label, errors);

    // CR 400.7d — `$source.manaSpentOnCast` reads a record the cast payment
    // takes only for a card declaring `noteManaSpent: true`; without it every
    // read is a silent 0. Checked before the `effects` early return: the ref
    // lives on the card's ability sites.
    if (
        def.noteManaSpent !== true &&
        readsSourceManaSpentOnCast([
            def.triggeredAbilities,
            def.activatedAbilities,
            def.triggeredGrantTemplates,
        ])
    ) {
        errors.push(
            `${label}: reads "${SOURCE_MANA_SPENT_ON_CAST_REF}" but does not declare noteManaSpent: true — the mana spent to cast it is never recorded, so the value always reads 0`
        );
    }

    // CR 603.11 — an as-enters copy's linked trigger is an Effect Script too,
    // reading the copied card as `$copied` (`AsEntersChoice.whenCopied`).
    const choiceList = def.entersWith?.asEnters ?? [];
    for (let i = 0; i < choiceList.length; i++) {
        const choice = choiceList[i];
        if (choice.kind !== "copy" || !choice.whenCopied) continue;
        validateEffectOpList(
            choice.whenCopied.effects,
            `${label}: asEnters copy whenCopied`,
            COPY_LINKED_TRIGGER_BINDINGS,
            errors,
            undefined
        );
    }

    if (def.effects === undefined) return errors;

    // 3 — mutual exclusivity per effect site (ADR 0045: one authoring mode
    // per site; `modes` carries its own per-mode resolution sites).
    const entries = [
        ["resolve", !!def.resolve],
        ["resolveSteps", !!def.resolveSteps],
        ["effect", def.effect !== undefined],
        ["modes", !!def.modes],
    ] as const;
    for (let i = 0; i < entries.length; i++) {
        const [field, present] = entries[i];
        if (present) {
            errors.push(
                `${label}: declares both effects[] and ${field} — one authoring mode per effect site`
            );
        }
    }

    // A spell's source is the stack item, not a permanent — no `$source`; and a
    // spell has no firing event, so `$event` is illegal (ADR 0049).
    validateEffectOpList(def.effects, label, EMPTY_BINDINGS, errors, undefined);
    battlefieldMoveZoneSkipErrors(def.effects, def, label, errors);

    // CR 105.1 / 207.2c (issue #7211) — `{ colorsSpentToCast: true }` reads
    // `StackItem.notedManaSpent`, which the cast-payment seam records ONLY for
    // a card declaring `noteManaSpent: true`. Without it the record is absent
    // and every converge clause reads 0 colours — a silent no-op, not an error.
    // A read inside a token's or a delayed trigger's body resolves as THAT
    // ability, on a stack item with no record — the same silent 0.
    const convergeSites = colorsSpentToCastSites(def.effects);
    if (convergeSites.spell && !def.noteManaSpent) {
        errors.push(
            `${label}: reads { colorsSpentToCast: true } but does not declare noteManaSpent: true — the mana spent to cast it is never recorded, so the value always reads 0`
        );
    }
    if (convergeSites.nested) {
        errors.push(
            `${label}: reads { colorsSpentToCast: true } inside a createToken token or delayedTrigger body — that body resolves as an ability, not as the spell, so it has no mana spent to cast it`
        );
    }

    // exileSelf / shuffleSelfIntoLibrary on a PERMANENT spell (issue #1097) —
    // see `SELF_REDIRECT_OPS`'s own doc comment: the flag they set is never
    // read by a permanent's resolution branch, so it silently no-ops instead
    // of doing what the card author intended.
    if (
        def.types?.some((t) =>
            (PERMANENT_TYPES as readonly string[]).includes(t)
        )
    ) {
        const hits: Record<string, unknown>[] = [];
        findOpsWithNames(def.effects, SELF_REDIRECT_OPS, hits);
        for (let i = 0; i < hits.length; i++) {
            const hit = hits[i];
            errors.push(
                `${label}: declares "${String(hit.op)}" but is a permanent card (types: ${def.types!.join("/")}) — CR 608.2n's self-redirect (graveyard→exile/library/hand) is only ever read by finalizeSpellResolution's NON-permanent branch; a permanent spell resolves onto the battlefield instead, so this flag is silently never consumed`
            );
        }
    }

    // CR 702.96a/b (issue #3215) — an OVERLOAD card must reach its objects
    // through `forEach { set: "targets" }`, never through a fixed `{ target: n }`
    // slot. Overload replaces every "target" in the spell's text with "each",
    // and this engine expresses that by swapping what `SpellContext.targets`
    // CONTAINS (`overloadAffectedTargets`, `gre/overload.ts`) — a set of one in
    // the printed mode, of every matching object when overloaded. A slot
    // reference reads element 0 of that set and nothing else, so an overload
    // card authored with `{ target: 0 }` destroys exactly one creature for its
    // overload price: correct-looking in the printed mode, silently
    // half-implemented in the mode the keyword exists for. Nothing else would
    // catch it — the smoke sweep resolves the printed mode, and the overloaded
    // mode has no announced target to make illegal.
    if (def.overload) {
        const slots: unknown[] = [];
        findTargetSlotRefs(def.effects, slots);
        if (slots.length > 0) {
            errors.push(
                `${label}: declares overload (CR 702.96) but its script uses ${slots.length} fixed { target: n } slot reference(s) — an overloaded cast announces no targets (CR 702.96b), so a slot reads only the first swept object; reach them with forEach { set: "targets" } instead`
            );
        }
        // …and it must sweep exactly ONCE (PR #3288 review finding 2). The
        // "each" set is derived from the live board every time a SpellContext
        // is built, and a resolution that suspends for a choice builds a new
        // one on resume — while `forEach` freezes its own members at ITS entry.
        // With one sweep those two facts never meet: the freeze happens before
        // anything can suspend. With two, the second sweep's members depend on
        // whether the first one suspended, so the same board can resolve two
        // ways. Determinism is a hard property of this engine (no event log,
        // seeded PRNG), so the second sweep is refused rather than given a
        // semantics nobody has had to choose yet.
        const sweeps = countTargetSetSweeps(def.effects);
        if (sweeps > 1) {
            errors.push(
                `${label}: declares overload (CR 702.96) and sweeps forEach { set: "targets" } ${sweeps} times — the "each" set is re-derived from the live board per resolution context, so a second sweep resolves differently depending on whether the first one suspended for a choice; express the whole effect in ONE sweep`
            );
        }
    }
    return errors;
}

/** Collects every `EffectTargetRef` (`{ target: <number> }`) anywhere in a
 *  script tree, at any nesting depth and in any field position (`target`, `of`,
 *  `cards`, `controllerOf`, …). Shape-matched rather than field-matched because
 *  the slot ref is a VALUE the grammar accepts in many places, and a
 *  field-name list would rot the next time an Op accepts one. */
function countTargetSetSweeps(node: unknown): number {
    if (Array.isArray(node)) {
        return node.reduce<number>(
            (n, child) => n + countTargetSetSweeps(child),
            0
        );
    }
    if (node === null || typeof node !== "object") return 0;
    const obj = node as Record<string, unknown>;
    const select = obj.select as { set?: unknown } | undefined;
    const self =
        obj.op === "forEach" &&
        typeof select === "object" &&
        select !== null &&
        select.set === "targets"
            ? 1
            : 0;
    return (
        self +
        Object.values(obj).reduce<number>(
            (n, value) => n + countTargetSetSweeps(value),
            0
        )
    );
}

/** True iff a `{ colorsSpentToCast: true }` value appears anywhere in a script
 *  tree (issue #7211). Shape-matched for `findTargetSlotRefs`'s reason: the
 *  value is legal in every numeric position, and a field list would rot. */
function containsColorsSpentToCast(node: unknown): boolean {
    if (Array.isArray(node)) return node.some(containsColorsSpentToCast);
    if (node === null || typeof node !== "object") return false;
    if (isColorsSpentToCastValue(node)) return true;
    return Object.values(node).some(containsColorsSpentToCast);
}

/** Where a SPELL script reads `{ colorsSpentToCast: true }` (issue #7211):
 *  `spell` — in a body that resolves as the spell itself; `nested` — inside a
 *  body that resolves later as an ABILITY of its own (a `createToken` token's
 *  abilities, a `delayedTrigger`'s effects, a `whenPrevented` body), whose
 *  stack item carries no record of the spell's mana. */
function colorsSpentToCastSites(node: unknown): {
    spell: boolean;
    nested: boolean;
} {
    const found = { spell: false, nested: false };
    const walk = (n: unknown): void => {
        if (Array.isArray(n)) {
            n.forEach(walk);
            return;
        }
        if (n === null || typeof n !== "object") return;
        if (isColorsSpentToCastValue(n)) {
            found.spell = true;
            return;
        }
        const obj = n as Record<string, unknown>;
        const entries2 = Object.entries(obj);
        for (let i = 0; i < entries2.length; i++) {
            const [key, value] = entries2[i];
            const abilityBody =
                (obj.op === "createToken" && key === "token") ||
                (obj.op === "delayedTrigger" && key === "effects") ||
                (obj.op === "preventDamage" && key === "whenPrevented");
            if (abilityBody) {
                if (containsColorsSpentToCast(value)) found.nested = true;
            } else {
                walk(value);
            }
        }
    };
    walk(node);
    return found;
}

function findTargetSlotRefs(node: unknown, out: unknown[]): void {
    if (Array.isArray(node)) {
        for (let i = 0; i < node.length; i++) {
            const child = node[i];
            findTargetSlotRefs(child, out);
        }
        return;
    }
    if (node === null || typeof node !== "object") return;
    const obj = node as Record<string, unknown>;
    if (typeof obj.target === "number") {
        out.push(obj);
        return;
    }
    const valueList = Object.values(obj);
    for (let i = 0; i < valueList.length; i++) {
        const value = valueList[i];
        findTargetSlotRefs(value, out);
    }
}

/** No implicit bindings — a spell site provides no `$source` (its source is
 *  the resolving stack item, not a battlefield permanent). */
/** Op-name singletons for the CR 701.44c/d nesting gate above (issue #2376). */
const FOR_EACH_OP: ReadonlySet<string> = new Set(["forEach"]);
const EXPLORE_OP: ReadonlySet<string> = new Set(["explore"]);
const GRANT_ABILITY_OP: ReadonlySet<string> = new Set(["grantAbility"]);

const EMPTY_BINDINGS: ReadonlySet<string> = new Set();
/** The bindings an ability site provides for free: `$source` (issue #803) and
 *  `$host` (issue #1341 — the permanent the source is attached to, CR 701.3).
 *  `$host` is declared STATICALLY at every ability site even though it is only
 *  seeded at runtime for an actually-attached source: an unattached source
 *  resolves it to undefined and the reading Op skips (CR 608.2b), exactly as
 *  `$source` does for a source that has left the battlefield. */
const ABILITY_BINDINGS: ReadonlySet<string> = new Set([
    "$source",
    "$host",
    // CR 702.184a (issue #10528) — the permanent tapped to pay the cost.
    "$costTapped",
]);
/** What `AsEntersChoice.whenCopied`'s body may read: the ability site's own, and
 *  the card the copy effect copied. */
const COPY_LINKED_TRIGGER_BINDINGS: ReadonlySet<string> = new Set([
    ...ABILITY_BINDINGS,
    "$copied",
]);

/** The narrow ability slice the ability-site validator reads. Both
 *  `ActivatedAbility` and `TriggeredAbility` satisfy it structurally.
 *  `aiEffects` (PRD #1423, issue #1431) is included so
 *  `validateAbilityAiEffectsScript` below can read it (issue #1514). */
export type AbilityEffectScriptHost = {
    id: string;
    effects?: unknown;
    /** CR 611.2c (issue #3379) — a granted template's frozen-payload bindings
     *  (`TriggeredAbility.payloadBindings`), seeded into its body's scope. */
    payloadBindings?: unknown;
    resolve?: unknown;
    resolveSteps?: unknown;
    aiEffects?: unknown;
    /** CR 700.2 / 603.3c — the announce-time mode list of a modal ACTIVATED
     *  (issue #1341) or TRIGGERED (issue #2461) ability. Read only to enforce
     *  its mutual exclusivity with an ability-level body below; the modes'
     *  own scripts are validated as separate synthetic sites
     *  (`cards/__tests__/effectSites.helper.ts`). */
    modes?: unknown;
    /** CR 602.1b (issue #3685) — an ACTIVATED ability's declarative
     *  "Activate only if …" restriction. Validated against the activation-time
     *  subset `activationConditionErrors` states. */
    activationCondition?: unknown;
    /** Read only by the `manaAbilityEffects` gate: the script runs on a mana
     *  ability (`useStack: false`) alone. */
    useStack?: unknown;
    /** CR 605.1a / 605.3b (issue #5509) — a mana ability's stackless Effect
     *  Script. Validated by `manaAbilityEffectsErrors`. */
    manaAbilityEffects?: unknown;
    /** Read only by the `manaAbilityEffects` gate: the tap-for-mana paths
     *  that run that script are reached by a `{T}` or sacrifice cost leg. */
    cost?: unknown;
    /** Issue #10978 — read only by the battlefield `moveZone` gate
     *  (`battlefieldMoveZoneSkipErrors`): the announced groups' zones. */
    targetRequirement?: unknown;
    additionalTargetRequirements?: unknown;
};

/** Validates an ABILITY-SITE Effect Script (activated / triggered, issue
 *  #803). Same Op-list checks as the spell site, plus the ability-specific
 *  mutual exclusivity (`effects[]` XOR `resolve`/`resolveSteps`) and the
 *  `$source` implicit binding. `label` identifies the owning card; the ability
 *  id is appended for a legible catalogue-sweep error. Returns [] when the
 *  ability has no `effects[]`.
 *
 *  `triggerEventType` (ADR 0049, issue #865) is the firing event's type when the
 *  ability is a TRIGGERED ability — it makes `$event.<field>` refs legal at this
 *  site and drives the family / census check. Omitted (undefined) for an
 *  ACTIVATED ability, where there is no firing event so `$event` is rejected. */
export function validateAbilityEffectScript(
    ability: AbilityEffectScriptHost,
    cardLabel: string,
    triggerEventType?: string | readonly string[]
): string[] {
    const errors: string[] = [];
    const label = `${cardLabel} ability "${ability.id}"`;

    // CR 700.2 / 603.3c (issue #2461) — a MODAL ability's body lives on its
    // modes; declaring an ability-level body TOO is a silent bug, because
    // resolution dispatches the mode and ignores the ability-level one (see the
    // modal branches in `resolveTopOfStack`). Checked BEFORE the
    // `effects === undefined` early return below: the whole point of a modal
    // ability is that it has no ability-level `effects[]` to hang the check
    // off, so the spell-site pattern (which keys off `def.effects`) would never
    // fire here. This closes the same gap for `ActivatedAbility.modes`, which
    // has been unguarded since #1341.
    if (ability.modes) {
        const entries = [
            ["effects", ability.effects !== undefined],
            ["resolve", !!ability.resolve],
            ["resolveSteps", !!ability.resolveSteps],
        ] as const;
        for (let i = 0; i < entries.length; i++) {
            const [field, present] = entries[i];
            if (present) {
                errors.push(
                    `${label}: declares both modes[] and ${field} — a modal ability's body lives on its modes`
                );
            }
        }
    }

    // CR 602.1b (issue #3685) — checked BEFORE the `effects === undefined`
    // early return: the restriction gates activation, whatever authoring mode
    // the ability's body uses.
    if (ability.activationCondition !== undefined) {
        const eList = activationConditionErrors(ability.activationCondition);
        for (let i = 0; i < eList.length; i++) {
            const e = eList[i];
            errors.push(`${label}: ${e}`);
        }
    }

    // CR 605.1a / 605.3b (issue #5509) — checked BEFORE the `effects ===
    // undefined` early return: a mana ability carries no stack `effects[]`.
    if (ability.manaAbilityEffects !== undefined) {
        manaAbilityEffectsErrors(ability, label, errors);
    }

    if (ability.effects === undefined) return errors;

    if (ability.resolve) {
        errors.push(
            `${label}: declares both effects[] and resolve — one authoring mode per effect site`
        );
    }
    if (ability.resolveSteps) {
        errors.push(
            `${label}: declares both effects[] and resolveSteps — one authoring mode per effect site`
        );
    }

    validateEffectOpList(
        ability.effects,
        label,
        ABILITY_BINDINGS,
        errors,
        eventTypeList(triggerEventType),
        payloadBindingScope(ability.payloadBindings)
    );
    battlefieldMoveZoneSkipErrors(ability.effects, ability, label, errors);
    // CR 601.2 / 602.1a (issue #7211) — only a SPELL is cast; an ability is
    // activated or triggered, so "the number of colors of mana spent to cast
    // this spell" has no referent here; the record an activation notes is ITS
    // activation cost.
    if (containsColorsSpentToCast(ability.effects)) {
        errors.push(
            `${label}: reads { colorsSpentToCast: true } — an ability is not cast, so it has no mana spent to cast it; only a spell-site script may read it`
        );
    }
    return errors;
}

/** CR 605.1a / 605.3b (issue #5509) — a mana ability's stackless Effect
 *  Script (`ActivatedAbility.manaAbilityEffects`). It runs as the mana
 *  ability resolves, off the stack, so: only a mana ability (`useStack:
 *  false`) may carry one; every top-level Op is one of
 *  `MANA_ABILITY_EFFECT_OPS` (no construct, no resolution choice, a reversal
 *  for the untap-toggle); and no Op names an announced target, which a mana
 *  ability never has (CR 605.1a). The Op list itself gets the ability-site
 *  checks (`$source` bound, no `$event`). */
function manaAbilityEffectsErrors(
    ability: AbilityEffectScriptHost,
    label: string,
    errors: string[]
): void {
    const site = `${label} manaAbilityEffects`;
    if (ability.useStack !== false) {
        errors.push(
            `${site}: declared on an ability that is not a mana ability (useStack: false) — only the tap-for-mana paths run it`
        );
    }
    const cost = ability.cost as
        | { tap?: unknown; sacrifice?: unknown }
        | undefined;
    if (cost?.tap !== true && cost?.sacrifice !== true) {
        errors.push(
            `${site}: needs a tap or sacrifice cost leg — only the tap-for-mana paths run it`
        );
    }
    const ops = ability.manaAbilityEffects;
    if (!Array.isArray(ops) || ops.length === 0) {
        errors.push(`${site}: must be a non-empty EffectOp[]`);
        return;
    }
    for (let i = 0; i < ops.length; i++) {
        const entry = ops[i];
        const op = (entry as { op?: unknown } | null)?.op;
        if (typeof op !== "string" || !isManaAbilityEffectOp(op)) {
            errors.push(
                `${site}[${i}]: op ${JSON.stringify(op)} is not admitted at the mana-ability site (MANA_ABILITY_EFFECT_OPS)`
            );
        }
    }
    if (maxAnnouncedTargetSlot(ops) >= 0) {
        errors.push(
            `${site}: names an announced target — a mana ability never requires one (CR 605.1a)`
        );
    }
    validateEffectOpList(ops, site, ABILITY_BINDINGS, errors, undefined);
}

// ─── AI-only shadow scripts (`aiEffects`, PRD #1423, issue #1431) ──────────
//
// `aiEffects` is a valuation-only `EffectOp[]` sketch attached to a
// `resolve()`/`resolveSteps` card or ability: it is NEVER dispatched by the
// interpreter/`getResolveFn`/`getAbilityEffectFn` — only walked, structurally,
// by `OP_VALUERS` (`convex/gre/ai/opValuers.ts` via `dslSpellScriptValue` /
// `dslAbilityScriptValue`, `convex/gre/ai/cardScriptValue.ts`) to give the
// bot's card-quality signal something to score. Because it is data walked at
// runtime rather than code the interpreter type-checks, an unregistered Op
// name, a dangling ref, or a non-JSON-pure value silently hits the walker's
// defensive `ZERO_OP_VALUE` default instead of throwing — recreating exactly
// the "silent AI-blindness" failure class the shadow-script mechanism exists
// to close (issue #1514). The two validators below run the IDENTICAL
// schema/vocabulary/ref/purity checks `validateEffectScript` /
// `validateAbilityEffectScript` run on a real `effects[]` script, MINUS the
// mutual-exclusivity check: a shadow script legitimately — and by design —
// coexists with `resolve()`/`resolveSteps` on the very same site (that's the
// whole point of the mechanism: it exists ONLY where there's no real
// `effects[]` to value instead), so declaring both is not an error here.

/** Validates a card's SPELL-SITE `aiEffects` shadow script statically. Same
 *  grounding as `validateEffectScript`'s spell-site check (no `$source`, no
 *  firing `$event` — ADR 0049): a spell's source is the resolving stack item,
 *  not a permanent, and a spell never fires from an event. Returns [] when
 *  the card has no `aiEffects`. */
export function validateAiEffectsScript(def: EffectScriptHost): string[] {
    const errors: string[] = [];
    if (def.aiEffects !== undefined) {
        validateEffectOpList(
            def.aiEffects,
            `${def.name} (${def.id}) aiEffects`,
            EMPTY_BINDINGS,
            errors,
            undefined
        );
    }
    // A cast-time mode's sketch is a spell site of its own (CR 700.2).
    const modes = def.modes ?? [];
    for (let i = 0; i < modes.length; i++) {
        const mode = modes[i];
        if (mode.aiEffects === undefined) continue;
        validateEffectOpList(
            mode.aiEffects,
            `${def.name} (${def.id}) mode "${mode.id}" aiEffects`,
            EMPTY_BINDINGS,
            errors,
            undefined
        );
    }
    return errors;
}

/** Validates an ABILITY-SITE (activated/triggered) `aiEffects` shadow script
 *  statically. Same `$source` implicit binding and `$event` scope
 *  (`triggerEventType`, ADR 0049) as `validateAbilityEffectScript`'s real
 *  check. Returns [] when the ability has no `aiEffects`. */
export function validateAbilityAiEffectsScript(
    ability: AbilityEffectScriptHost,
    cardLabel: string,
    triggerEventType?: string | readonly string[]
): string[] {
    const errors: string[] = [];
    if (ability.aiEffects === undefined) return errors;
    const label = `${cardLabel} ability "${ability.id}" aiEffects`;
    validateEffectOpList(
        ability.aiEffects,
        label,
        ABILITY_BINDINGS,
        errors,
        eventTypeList(triggerEventType)
    );
    return errors;
}
