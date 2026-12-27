// Reserved `$target<N>` ref grammar (ADR 0045, issue #2065).
//
// The Effect Script ref namespace holds three RESERVED names — ones no `bind`
// declares and no Op writes — alongside author-declared bindings:
//
//   `$source`  (SOURCE_BINDING, interpreter.ts) — the ability's own source
//   `$each`    (EACH_BINDING,   interpreter.ts) — a forEach body's member
//   `$target<N>`                (here)          — an announced target slot
//
// `$target<N>` closes the one gap the other two leave: reading a
// CHARACTERISTIC of an announced target before any Op has bound it. Winnow
// ("Destroy target nonland permanent if another permanent with the same name
// is on the battlefield") needs the target's own NAME as the filter of a board
// count, and no Op runs before that count to bind it.
//
// The grammar lives in its OWN module, imported by BOTH the interpreter and
// the static validator, because a reserved ref has more than one consumer and
// those consumers do not otherwise share code: the interpreter resolves it and
// the validator ref-checks it against the declared-binding map. A private copy
// in each would let the two drift — and a drift here is silent, since the
// interpreter's fallback for an unrecognised ref is `undefined` (skip), not an
// error.
//
// Deliberately NOT a new construct: bind/ref/if/forEach stay frozen (ADR 0045).
// This is a reserved NAME in the existing ref namespace, exactly as `$source`
// and `$each` already are.

/** The reserved prefix of an announced-target ref (`$target0`, `$target1`, …).
 *  The digits are the zero-based index into the announced `targets` array —
 *  the same index the `{ target: N }` object selector uses. */
export const TARGET_BINDING_PREFIX = "$target";

/** CR 607.2d (issue #3809) — the reserved ref naming the creature type chosen
 *  as the resolving ability's SOURCE permanent entered ("the chosen type" of
 *  a linked ability — Brass Herald). Legal only in a SUBTYPE position
 *  (`EffectCardFilter.subtype`, `setSubtype.subtypes`); the interpreter reads
 *  it through `SpellContext.getChosenSubtypes`, never the binding store, so
 *  it needs no bind and a bind cannot shadow it (the `.` is not a legal
 *  binding-name character). */
export const SOURCE_CHOSEN_SUBTYPE_REF = "$source.chosenSubtype";

/** CR 400.7d — the reserved ref naming the X its resolving ability's SOURCE
 *  permanent was cast with (`CardInstanceState.chosenXOnCast`). Legal only in
 *  a NUMERIC position at an ability site; the interpreter reads it through
 *  `SpellContext.getSourceChosenXOnCast`, never the binding store, so a source
 *  that has already left still answers (CR 608.2h) where the `$source`
 *  snapshot was never seeded. `{ X: true }` is NOT this read: it reads the
 *  resolving stack item, and a trigger fired after a save/load holds no X. */
export const SOURCE_CHOSEN_X_ON_CAST_REF = "$source.chosenXOnCast";

/** CR 400.7d — the reserved ref naming the TOTAL amount of mana spent to cast
 *  the spell its resolving ability's SOURCE permanent was ("the amount of mana
 *  spent to cast her"): the sum of `CardInstanceState.notedManaSpentOnCast`
 *  over every colour, colourless included. Same reach and same reader as
 *  {@link SOURCE_CHOSEN_X_ON_CAST_REF}. The record is taken only for a
 *  definition declaring `noteManaSpent`, which `validateEffectScript`
 *  requires of any card reading this ref. */
export const SOURCE_MANA_SPENT_ON_CAST_REF = "$source.manaSpentOnCast";

/** The reserved numeric refs that read how the SOURCE permanent was cast. */
export const SOURCE_CAST_NUMBER_REFS: ReadonlySet<string> = new Set([
    SOURCE_CHOSEN_X_ON_CAST_REF,
    SOURCE_MANA_SPENT_ON_CAST_REF,
]);

/** True iff a `$source.manaSpentOnCast` ref appears anywhere in the tree.
 *  Shape-matched, not walked by field: a ref is legal in every numeric
 *  position, and a field list would rot. */
export function readsSourceManaSpentOnCast(node: unknown): boolean {
    if (Array.isArray(node)) return node.some(readsSourceManaSpentOnCast);
    if (node === null || typeof node !== "object") return false;
    if ((node as { ref?: unknown }).ref === SOURCE_MANA_SPENT_ON_CAST_REF)
        return true;
    return Object.values(node).some(readsSourceManaSpentOnCast);
}

/** The only property path the reserved target ref supports today (CR 201.2 —
 *  the target's live name). Extending this list is a deliberate act: each
 *  property needs a resolver on the matching typed path (the STRING path,
 *  `resolveNameRef`, for `.name`), so an unlisted property must stay a static
 *  rejection rather than a silent `undefined` at runtime. */
export const TARGET_NAME_PROPERTY = "name";

/** CR 208.1 + CR 608.2h (issue #10361) — the second property the reserved
 *  target ref supports: the announced target's LIVE power, read in a NUMERIC
 *  position as the Op resolves ("Target creature you control deals damage
 *  equal to its power to target creature you don't control" — Rabid Bite).
 *  The effect reads the object's current information (CR 608.2h), so this is
 *  the layer-computed power at that moment, never a snapshot taken earlier in
 *  the script. Resolved on the NUMBER path (`resolveValue`), as `.name` is on
 *  the string path; a slot blanked by the CR 608.2b legality gate, or one
 *  whose object has left the battlefield, reads nothing and the Op skips. */
export const TARGET_POWER_PROPERTY = "power";

/** CR 208.1 + CR 608.2h — the announced target's LIVE toughness, read exactly
 *  as {@link TARGET_POWER_PROPERTY} is ("Double target creature's power and
 *  toughness": +0/+X where X is its toughness, CR 701.10b). */
export const TARGET_TOUGHNESS_PROPERTY = "toughness";

/** The numeric properties the reserved target ref supports (CR 208.1). */
export type TargetStat =
    | typeof TARGET_POWER_PROPERTY
    | typeof TARGET_TOUGHNESS_PROPERTY;

/** `$target<N>` → N, or null when `binding` is not the reserved shape.
 *  Fail-closed on everything else: `$targets`, `$target`, `$target1x` and
 *  `$targetX` are ordinary (undeclared) binding names, not slot refs. */
export function parseTargetBinding(binding: string): number | null {
    if (!binding.startsWith(TARGET_BINDING_PREFIX)) return null;
    const digits = binding.slice(TARGET_BINDING_PREFIX.length);
    if (digits.length === 0 || !/^[0-9]+$/.test(digits)) return null;
    return Number(digits);
}

/** True when `binding` is the reserved target-slot shape — the guard a `bind`
 *  name check uses to keep an author from SHADOWING a reserved name (the
 *  interpreter resolves `$target0` from `ctx.targets` and never consults the
 *  binding store, so a shadowing bind would be silently ignored). */
export function isReservedTargetBinding(binding: string): boolean {
    return parseTargetBinding(binding) !== null;
}

/** `$<binding>.name` → the binding name, or null when `ref` is not that exact
 *  shape (issue #2711). The CR 608.2h LAST-KNOWN name of an object SNAPSHOT
 *  binding — a `bind` on destroy/exile/moveZone/sacrifice, or a graveyard-set
 *  `forEach`'s `$each` — read from the snapshot's own `SNAP_NAME` slot rather
 *  than from any zone, which is what makes "all cards with the same name as
 *  THAT card" expressible for a card the script has already moved (Haunting
 *  Echoes exiles a graveyard card, then sweeps the library by its name).
 *
 *  Deliberately the SAME property spelling as `$target<N>.name` above: both
 *  read CR 201.2's one characteristic, differing only in where the object
 *  comes from (an announced slot vs. a binding). The reserved target shape is
 *  rejected here so the two parsers stay disjoint and each caller dispatches
 *  on exactly one of them.
 *
 *  Fail-closed like its sibling: a bare `$c` (no property) and `$c.power` both
 *  return null, so the caller falls through to its ordinary handling. */
export function parseSnapshotNameRef(ref: string): string | null {
    if (parseTargetNameRef(ref) !== null) return null;
    const dot = ref.indexOf(".");
    if (dot < 0) return null;
    const binding = ref.slice(0, dot);
    if (!/^\$[A-Za-z][A-Za-z0-9]*$/.test(binding)) return null;
    return ref.slice(dot + 1) === TARGET_NAME_PROPERTY ? binding : null;
}

/** `$target<N>.name` → N, or null when `ref` is not that exact reserved ref.
 *  Note the two rejections that matter, both fail-closed by construction:
 *  a bare `$target0` (no property — nothing to read) and `$target0.<other>`
 *  (an unsupported property path) both return null, so the caller falls
 *  through to its ordinary "unknown ref" handling instead of guessing. */
export function parseTargetNameRef(ref: string): number | null {
    const dot = ref.indexOf(".");
    if (dot < 0) return null;
    const slot = parseTargetBinding(ref.slice(0, dot));
    if (slot === null) return null;
    return ref.slice(dot + 1) === TARGET_NAME_PROPERTY ? slot : null;
}

/** `$target<N>.power` / `$target<N>.toughness` → the slot and the stat, or null
 *  when `ref` is not exactly one of them (issue #10361). Disjoint from {@link parseTargetNameRef} by construction —
 *  each accepts one property — so a caller dispatches on exactly one: a
 *  stat ref in a `name` position stays a static error, and a `.name` ref
 *  in a numeric position likewise. */
export function parseTargetStatRef(
    ref: string
): { readonly slot: number; readonly stat: TargetStat } | null {
    const dot = ref.indexOf(".");
    if (dot < 0) return null;
    const slot = parseTargetBinding(ref.slice(0, dot));
    if (slot === null) return null;
    const stat = ref.slice(dot + 1);
    return stat === TARGET_POWER_PROPERTY || stat === TARGET_TOUGHNESS_PROPERTY
        ? { slot, stat }
        : null;
}
