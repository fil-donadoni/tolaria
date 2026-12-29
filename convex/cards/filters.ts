// Filter type system shared by trigger factories (ADR 0002).
//
// Per-event filter vocabularies. Each filter type is paired with a pure
// matcher; matchers take an entity (permanent / spell event / damage source
// description / player) plus the filter and an optional FilterMatchContext.
// No engine state mutation — matchers are referentially transparent in their
// inputs so they can be reused across the engine, the UI, and tests.
//
// PermanentFilter is the canonical name (a permanent is on-battlefield by
// definition, CR 110.1 — `BattlefieldFilter` would be redundant).

import type { CardType, Color } from "./types";
import { hasKeywordAbility } from "../gre/hexproofQuality";

// --- Shared match context ---

/** Optional context passed to matchers to resolve scope predicates
 *  (`controllerRelation`, `relation`). Fields are set by the caller (typically
 *  a trigger factory at fire time) from the source permanent / event payload. */
export interface FilterMatchContext {
    /** Instance id of the trigger's source permanent (CR 603 — "this"). Used
     *  by `controllerRelation: "self"` to identify the source itself. */
    selfInstanceId?: string;
    /** Instance id of the permanent the source is attached to (CR 303.4b —
     *  the `attachedTo` host of an Aura or Equipment source).
     *  Read only by `PermanentFilter.hostOfSource`; undefined for an
     *  unattached source. */
    selfAttachedToId?: string;
    /** Controller of the trigger's source at trigger time (CR 109.4). Used by
     *  `"you"` / `"opponents"` relation checks. */
    selfControllerId?: string;
    /** The colour(s) the source chose as it entered (CR 105.4, CR 614.12a —
     *  its stored `chosenModeId`). Read only by
     *  `PermanentFilter.colorChosenBySource`; empty or absent when the source
     *  chose none. */
    selfChosenColors?: ReadonlyArray<Color>;
    /** The creature type(s) the source chose as it entered (its stored
     *  `chosenSubtypes`, CR 607.2d / 614.12a). Read only by
     *  `PermanentFilter.subtypeChosenBySource`; empty or absent when the
     *  source chose none. */
    selfChosenSubtypes?: ReadonlyArray<string>;
    /** The card name the source chose (its stored `chosenName`, CR 607.2d /
     *  614.12a). Read only by `PermanentFilter.nameChosenBySource`, together
     *  with {@link hasName}; absent when the source chose none. */
    selfChosenName?: string;
    /** CR 709.4a — "an object has the chosen name if one of its names is the
     *  chosen name". Injected by the caller (the static context's
     *  `hasChosenName`) so this matcher stays a leaf module with no registry
     *  import; absent, a `nameChosenBySource` filter matches nothing
     *  (fail-closed). */
    hasName?: (card: MatchablePermanent, name: string) => boolean;
    /** Active player at trigger time (CR 500.1). Used by PlayerFilter's
     *  `"active"` / `"non-active"` relation. */
    activePlayerId?: string;
    /** Resolves a permanent's LIVE supertypes (CR 205.4a) for `supertypes`
     *  filters. Injected by engine call sites (`snowFilterCtx`) so the matcher
     *  stays a leaf module with no registry/snow import. When a `supertypes`
     *  filter is present and the card carries no `supertypes` field, the
     *  matcher calls this; absent both, a `supertypes` filter matches nothing
     *  (fail-closed). */
    supertypesOf?: (card: MatchablePermanent) => ReadonlyArray<string>;
}

// --- PermanentFilter (CR 110.1) ---

/** Declarative selector over permanents on the battlefield. Used by mass
 *  primitives (`destroyAll`, `dealDamageToEach`), trigger factories
 *  (`enteredTrigger.filter`, etc.), and mid-resolution choice pickers. All
 *  fields are combined with AND; omitted fields don't constrain. */
export interface PermanentFilter {
    /** Match permanents by exact printed name (CR 201.2 — "cards named ~").
     *  Read against the live `MatchablePermanent.name`; a caller that doesn't
     *  populate `name` never matches a name filter (fail-closed). AND with
     *  every other field. */
    name?: string;
    types?: CardType | CardType[];
    /** Match permanents whose `types` include EVERY one of these (CR 205.2b —
     *  an object can have more than one card type): "land creatures" is
     *  `types: "Creature", requireTypes: "Land"`. The conjunction `types`, an
     *  OR over its list, cannot say; the twin of
     *  `TargetRequirement.requireTypes`. Single value is shorthand for one
     *  type. AND with every other field. */
    requireTypes?: CardType | CardType[];
    /** Exclude permanents whose `types` include any of these (CR 205). The
     *  negative of `types`; used for "nonartifact creature" (The Abyss),
     *  "noncreature permanent", etc. Single value is shorthand for one type.
     *  AND with every other field. */
    excludeTypes?: CardType | CardType[];
    subtypes?: string | string[];
    /** Exclude permanents whose `subtypes` include any of these (CR 205.3/
     *  205.3i). The negative of `subtypes`; used for "non-Lair land" (the
     *  Planeshift Lair cycle's return-leg cost filter, CR 400.7 — a Lair
     *  cannot pay for its own or a sibling Lair's survival). Single value is
     *  shorthand for one subtype. AND with every other field. */
    excludeSubtypes?: string | string[];
    /** Match permanents that have ALL of these supertypes (CR 205.4a — e.g.
     *  "a snow land", "a snow Mountain"). Read against the LIVE supertype set
     *  on `MatchablePermanent.supertypes`, which engine call sites populate
     *  with `hasSnowSupertype` so `supertype-set` statics (Melting) and
     *  indefinite mutations (Arcum's Weathervane) are honored. AND with every
     *  other field. Single value is shorthand for one supertype. */
    supertypes?: string | string[];
    /** Exclude permanents that have ANY of these supertypes (CR 205.4a — the
     *  negative of `supertypes`). Used for "nonbasic land" (Wasteland,
     *  Price of Progress) — `excludeSupertypes: "Basic"`. Read against the same
     *  LIVE supertype set as `supertypes` (card's own supertypes, else the
     *  injected snow-aware `supertypesOf`). Single value is shorthand for one
     *  supertype. AND with every other field. */
    excludeSupertypes?: string | string[];
    /** Only match permanents whose `staticAbilities` contains this keyword. */
    requireAbility?: string;
    /** Skip permanents whose `staticAbilities` contains this keyword. */
    excludeAbility?: string;
    /** Filter by token-ness (CR 111.5 / 701.21 — "sacrifice a nontoken
     *  permanent"). `false` excludes token instances; `true` keeps only
     *  tokens. Omitted = no constraint. */
    isToken?: boolean;
    /** "Entered the battlefield this turn" (CR 400.7, issue #1458). `true`
     *  keeps only permanents that ENTERED the battlefield during the current
     *  turn (read off `MatchablePermanent.enteredThisTurn`, populated by
     *  engine call sites from the `enteredOnTurn` stamp `markEnteredThisTurn`
     *  writes, compared against `GameState.turn`); `false` keeps only
     *  permanents that were already on the battlefield when the turn began.
     *  Omitted = no constraint. AND with every other field, including
     *  `isToken` (Ocelot Pride's "a creature entered the battlefield under
     *  your control this turn"). Populated by `toPermanentFilter`
     *  (`convex/gre/effects/interpreter.ts`) for the `count`/`forEach`
     *  battlefield sites.
     *
     *  NOT summoning sickness: `isSummoningSick` stays true across the
     *  opponent's entire following turn (it clears only at its controller's
     *  untap step) and is re-set by a control change on a permanent that never
     *  changed zones — both would be false positives here. */
    enteredThisTurn?: boolean;
    /** "…that they controlled since the beginning of the turn" (Keldon
     *  Twilight, PLS). `true` keeps only permanents whose CURRENT controller
     *  has controlled them continuously since this turn began; `false` keeps
     *  only the ones that entered or changed control during it. Omitted = no
     *  constraint. Read off `MatchablePermanent.controlledSinceTurnStart`,
     *  populated by engine call sites from `hasControlledSinceTurnStart`
     *  (`convex/gre/controlContinuity.ts`) — the `enteredOnTurn` entry stamp
     *  AND the turn-scoped `GameState.controlChangedThisTurn` ledger together.
     *
     *  Strictly stronger than `!enteredThisTurn`, which sees only zone changes
     *  and would let a creature stolen this turn through. */
    controlledSinceTurnStart?: boolean;
    /** Exclude these instance ids from the match set. Used to skip a
     *  permanent's own id when an effect specifies "another permanent"
     *  (CR 109.2) or "permanents other than ~". */
    excludeInstanceIds?: ReadonlyArray<string>;
    /** Exclude the FILTER'S OWN SOURCE — "another <filter>" (CR 109.2), the
     *  declarative twin of `TargetRequirement.excludeSource` (issue #2367).
     *  `excludeInstanceIds` above can only carry ids known when the filter is
     *  AUTHORED, and a card definition's `ActivatedAbility.cost.sacrificeFilter`
     *  is a static object shared by every instance of the card — so "Sacrifice
     *  another artifact" (Legion Extruder) / "Sacrifice another Orc or Goblin"
     *  (Orc General) has no id to write down. This flag defers the id to match
     *  time: the source is `ctx.selfInstanceId`.
     *
     *  **Fail-CLOSED by construction.** When this is `true` and the caller
     *  supplied NO `ctx.selfInstanceId`, the filter matches NOTHING rather than
     *  falling through to "no constraint". That asymmetry is the whole point:
     *  this field's readers are the seven-odd cost-payability sites (bot move
     *  enumeration, both `game.ts` activation gates, the two client
     *  affordability gates, the pick builder, the candidate scan) and a site
     *  that forgets to thread the source id then reports the ability as
     *  UNACTIVATABLE — loud and harmless — instead of silently letting a
     *  permanent pay its own cost by sacrificing itself. AND with every other
     *  field. */
    excludeSource?: boolean;
    /** Restrict the match to the permanent the source is attached to (CR
     *  303.4b — "Sacrifice enchanted creature", where the source is the Aura
     *  paying the cost). AND with every other
     *  field.
     *
     *  **Fail-CLOSED by construction**, like `excludeSource`: with NO
     *  `ctx.selfAttachedToId` (an unattached source, or a caller that did not
     *  thread the host) the filter matches NOTHING, so a payability gate that
     *  forgets the host reports the ability as unactivatable rather than
     *  offering an arbitrary permanent as the victim. */
    hostOfSource?: boolean;
    /** Restrict the match set to exactly these instance ids (AND with every
     *  other field). Used to scope a choice to a single named permanent —
     *  e.g. the per-permanent optional-untap prompt (ATQ cluster E "you may
     *  choose not to untap this"). Omitted = no id constraint. */
    instanceIds?: ReadonlyArray<string>;
    /** Filter by derived colors (CR 202.2). Single color or set; match
     *  requires the permanent has AT LEAST ONE of the listed colors (OR
     *  semantics within the field, AND with other fields). Used by triggers
     *  like Mana Vortex's "whenever a Land matching {color}" cycle and by
     *  protection-style filters. */
    colors?: Color | Color[];
    /** Exclude permanents that have ANY of these colors (CR 105.2 — the negative
     *  of `colors`, as `excludeTypes` is of `types`): "nonblack creatures" is
     *  `excludeColors: ["B"]`. Read off the same DERIVED colour list as
     *  `colors`; an absent list is colourless (CR 105.2c) and passes. */
    excludeColors?: Color | Color[];
    /** Restrict the match to permanents of the colour the SOURCE chose as it
     *  entered (CR 105.4, CR 614.12a — "nontoken permanents of the chosen
     *  color"), read off the same derived colour list as `colors`. AND with
     *  every other field.
     *
     *  **Fail-CLOSED by construction**, like `hostOfSource`: with no
     *  `ctx.selfChosenColors` (a source that chose no colour, or a caller that
     *  did not thread the choice) the filter matches NOTHING. */
    colorChosenBySource?: true;
    /** Restrict the match to permanents with the creature type the SOURCE chose
     *  as it entered (CR 607.2d — "creatures you control of the chosen type").
     *  AND with every other field.
     *
     *  **Fail-CLOSED**, like `colorChosenBySource`: no
     *  `ctx.selfChosenSubtypes`, nothing matches. */
    subtypeChosenBySource?: true;
    /** Restrict the match to permanents that have the card name the SOURCE
     *  chose (CR 607.2d / 709.4a — "lands with the chosen name"), answered by
     *  `ctx.hasName` against `ctx.selfChosenName`. AND with every other field.
     *
     *  **Fail-CLOSED**, like `colorChosenBySource`: no chosen name yet, or a
     *  caller that threads no name reader, matches NOTHING. */
    nameChosenBySource?: true;
    /** At least one counter of this kind on the permanent (CR 122.1) —
     *  "permanents with phylactery counters on them" — or, with no `type`, at
     *  least one counter of any kind ("with counters on them"). Read off
     *  `MatchablePermanent.counters`; a caller that does not populate it
     *  matches nothing (fail-closed). The battlefield-side counterpart of
     *  `EffectCardFilter.hasCounter`, which `toPermanentFilter` does not
     *  propagate. AND with every other field. */
    hasCounter?: { type?: string };
    /** CR 301.5a — "equipped creature": `true` keeps only permanents an
     *  Equipment is attached to, `false` only those with none. Read off
     *  `MatchablePermanent.equipped`, which only a caller holding the BOARD can
     *  answer (the attachment lives on the Equipment's `attachedTo`, never on
     *  the host) — `isEquippedOnBoard` below. **Fail-CLOSED both ways**: an
     *  unpopulated field matches neither `true` nor `false`, so a reader with
     *  no board can never widen the set. The one board-holding static reader
     *  is the layer-6 derivation (`gre/layer6.ts`); a recomputed kind's
     *  predicate (a layer-7 `pt-buff`) gets no board and matches nothing.
     *  AND with every other field. */
    equipped?: boolean;
    /** Inclusive lower bound on HOW MANY colors the permanent has (CR 105.2b,
     *  issue #3837) — the battlefield-side counterpart of
     *  `EffectCardFilter.colorCountAtLeast`, propagated 1:1 by
     *  `toPermanentFilter`. Read off the DERIVED `colors` the same way
     *  `colors` itself is, so a layer-5 colour change (Painter's Servant)
     *  counts. FAIL-CLOSED on a missing colour list, exactly as
     *  `powerAtLeast` is on a missing power: an absent list counts as zero
     *  colours and does not match. */
    colorCountAtLeast?: number;
    /** Inclusive lower bound on effective power (CR 613 layer 7c). Matches
     *  only if `card.power !== undefined` and `card.power >= powerAtLeast`. */
    powerAtLeast?: number;
    /** Inclusive UPPER bound on effective power (CR 613 layer 7c) — "with power
     *  2 or less" (Enduring Innocence). Mirror of `powerAtLeast`, including its
     *  FAIL-CLOSED treatment of a missing power: a caller that cannot supply
     *  `card.power` (a noncreature permanent, or an event payload predating the
     *  field) does not match, so an unpopulated reader can never widen a
     *  restriction. */
    powerAtMost?: number;
    /** Inclusive lower bound on MANA VALUE (CR 202.3) — "a creature with mana
     *  value 6 or greater". Read off `MatchablePermanent.manaValue`, which on
     *  the battlefield values an `{X}` in the cost at 0 (CR 202.3e). FAIL-
     *  CLOSED like `powerAtLeast`: a caller that cannot supply `manaValue`
     *  (an event payload predating the field) does not match. */
    manaValueAtLeast?: number;
    /** Inclusive upper bound on MANA VALUE (CR 202.3). Same source and
     *  fail-CLOSED convention as `manaValueAtLeast`. Resolved to a number by
     *  `toPermanentFilter` (a dynamic `{ X: true }` ceiling is read there). */
    manaValueAtMost?: number;
    /** Exact MANA VALUE (CR 202.3). Same source and fail-CLOSED convention as
     *  `manaValueAtLeast`; resolved to a number by `toPermanentFilter`. */
    manaValueEquals?: number;
    /** Inclusive lower bound on effective toughness. Matches only if
     *  `card.toughness !== undefined` and `card.toughness >= toughnessAtLeast`. */
    toughnessAtLeast?: number;
    /** Inclusive UPPER bound on effective toughness (CR 208.1) — with
     *  `toughnessAtLeast`, an exact toughness ("a 1/1 creature"). Mirror of
     *  `powerAtMost`, FAIL-CLOSED on a missing toughness the same way. */
    toughnessAtMost?: number;
    /** "With toughness greater than its power" (CR 208.1): the permanent's
     *  effective toughness against its own effective power. FAIL-CLOSED when
     *  either is missing, like the bounds above. Read against an entry event's
     *  snapshot, which carries both effective numbers; the battlefield scans
     *  (`countControlledMatching`, `getBattlefieldIds`) hand over the raw
     *  toughness, so a counted form owes them the layered one first. */
    toughnessGreaterThanPower?: true;
    /** Controller relation between the permanent and the trigger's source
     *  (resolved via `FilterMatchContext`). "self" — the permanent IS the
     *  source; "you" — same controller as the source; "opponents" — different
     *  controller; "any" / undefined — no constraint. */
    controllerRelation?: "self" | "you" | "opponents" | "any";
    /** Only match permanents that are currently attacking (CR 508). Used by
     *  combat-scoped choice pickers (Raging River's per-attacker labelling).
     *  Omitted = no constraint. */
    isAttacking?: boolean;
    /** Only match permanents that are currently blocking (CR 509). Mirror of
     *  `isAttacking`; used by combat pump effects scoped to blockers (Piety).
     *  Omitted = no constraint. */
    isBlocking?: boolean;
    /** Filter by tapped state (CR 110.5). `true` keeps only tapped permanents,
     *  `false` only untapped. Used by mid-resolution choice pickers scoped to
     *  tapped permanents (Magnetic Mountain — "tapped blue creatures").
     *  Omitted = no constraint. */
    tapped?: boolean;
    /** Filter by the saddled designation (CR 702.171b). `true` keeps only
     *  saddled permanents, `false` only unsaddled ones. Omitted = no
     *  constraint. */
    saddled?: boolean;
    /** Filter by "was cast for its warp cost" (CR 702.185a). Same
     *  boolean-equality shape as `saddled`. Omitted = no constraint. */
    warped?: boolean;
    /** Token-provenance match (CR 111, 707.1). Keeps only tokens whose
     *  `createdBy` equals this instance id — "tokens created with this
     *  creature" (Tetravus). Omitted = no constraint. */
    createdBy?: string;
    /** OR ACROSS filter dimensions (issue #897) — a disjunctive clause list,
     *  mirroring `EffectCardFilter.any` (`convex/gre/effects/interpreter.ts`)
     *  for the on-battlefield filter shape (Magda, Brazen Outlaw's "an
     *  artifact or Dragon card": `types: "Artifact"` OR `subtypes: "Dragon"`,
     *  two DIFFERENT fields — distinct from the OR-WITHIN-a-field arrays
     *  `types`/`subtypes`/`colors` already support). Every other field on
     *  this interface is ANDed together; `any` is a non-empty array of full
     *  `PermanentFilter` clauses (each itself the existing AND-of-fields
     *  shape) — the permanent matches if it matches AT LEAST ONE clause in
     *  `any`, ANDed with every other top-level field present alongside `any`.
     *  Populated by `toPermanentFilter` (`convex/gre/effects/interpreter.ts`)
     *  when mapping an `EffectCardFilter` carrying `any` onto this shape, so
     *  battlefield `choice`/`count`/`forEach` sites (and the on-board pick
     *  validator in `pendingChoiceSubmit.ts`) honor the disjunction instead
     *  of silently dropping it. */
    any?: PermanentFilter[];
}

// --- SpellFilter (applied to SpellCastEvent) ---

/** Selector over a spell on the stack at cast time (CR 601.2i). Intentionally
 *  narrower than `PermanentFilter` — spells have no `isToken` and no granted
 *  static abilities to gate on. Used by `spellCastTrigger.filter`. */
export interface SpellFilter {
    types?: CardType | CardType[];
    /** Exclude spells whose `types` include any of these (CR 205). The
     *  negative of `types`; used for "noncreature spell" (Mystic Remora),
     *  "noncreature, nonartifact spell", etc. Single value is shorthand for
     *  one type. Mirrors `PermanentFilter.excludeTypes`. */
    excludeTypes?: CardType | CardType[];
    subtypes?: string | string[];
    colors?: Color | Color[];
    /** Exclude spells that have ANY of these colors (CR 105.2). The negative of
     *  `colors`, mirroring `excludeTypes`' relation to `types` exactly (ADR 0045
     *  "generalize, don't add" — a symmetric field on an existing filter, not a
     *  new one). A COLORLESS spell is the absence of colour (CR 202.2), never a
     *  sixth colour, so "whenever you cast a colorless spell" (Ugin, Eye of the
     *  Storms) is `excludeColors: ["W", "U", "B", "R", "G"]` — a spell with none
     *  of the five. Single value is shorthand for one colour. */
    excludeColors?: Color | Color[];
    /** Inclusive lower bound on HOW MANY of the five colours the spell has
     *  (CR 105.2b — "a multicolored object is two or more of the five
     *  colors"): "whenever you cast a multicolored spell" is
     *  `colorCountAtLeast: 2`. The SPELL twin of
     *  `EffectCardFilter.colorCountAtLeast`, same shape and same reason for a
     *  count over a flag: monocolored (CR 105.2a) is the same axis at a
     *  different bound. Colourless fails it (CR 105.2c — no colour to count). */
    colorCountAtLeast?: number;
    /** Inclusive lower bound on the spell's mana value as it sits on the stack
     *  (CR 202.3e — each `{X}` at its announced value): "whenever you cast a
     *  creature spell with mana value 6 or greater". The SPELL twin of
     *  `PermanentFilter.manaValueAtLeast`, and fail-CLOSED like it: a caller
     *  that cannot supply `MatchableSpell.manaValue` matches nothing. */
    manaValueAtLeast?: number;
    /** Inclusive upper bound on the same mana value (CR 202.3e): "whenever a
     *  player casts a spell with mana value 3 or less". The SPELL twin of
     *  `PermanentFilter.manaValueAtMost`, fail-CLOSED like the floor above. */
    manaValueAtMost?: number;
    /** OR ACROSS filter dimensions — the SPELL twin of `PermanentFilter.any`
     *  (issue #897), same semantics: a non-empty array of full `SpellFilter`
     *  clauses, the spell matching if it matches AT LEAST ONE, ANDed with every
     *  other top-level field present alongside it. For a selector whose two
     *  halves name DIFFERENT fields (issue #7205 — Mystic Forge's "artifact
     *  spells and colorless spells": `types: "Artifact"` OR
     *  `excludeColors: [W,U,B,R,G]`), which the OR-within-a-field arrays cannot
     *  say. */
    any?: SpellFilter[];
}

// --- DamageSourceFilter (applied to a damage source description) ---

/** Selector over a damage source at the moment damage is dealt (CR 120.3 /
 *  119.4). Designed against the projection produced by
 *  `describeDamageSource` in `convex/gre/replacements.ts` so the same shape
 *  works for permanent and stack-item sources. Used by triggers like
 *  "whenever a Red source deals damage to ~". */
export interface DamageSourceFilter {
    types?: CardType | CardType[];
    subtypes?: string | string[];
    colors?: Color | Color[];
    requireAbility?: string;
    controllerRelation?: "self" | "you" | "opponents" | "any";
}

// --- PlayerFilter ---

/** Selector over a player. Used by triggers that gate by who matches a
 *  scope predicate ("at the beginning of an opponent's upkeep, ...") or by
 *  life thresholds ("if a player has 10 or less life, ..."). */
export interface PlayerFilter {
    /** Relation to the source's controller / active player. "you" — same as
     *  source's controller; "opponent" — different from source's controller;
     *  "any" / undefined — no constraint; "active" — current active player;
     *  "non-active" — not the active player; "controller" — alias for "you"
     *  used by oracle phrasings that say "the controller of ~". */
    relation?:
        | "you"
        | "opponent"
        | "any"
        | "active"
        | "non-active"
        | "controller";
    /** Inclusive upper bound on life total. Matches only if
     *  `player.life <= lifeAtMost`. */
    lifeAtMost?: number;
    /** Inclusive lower bound on life total. Matches only if
     *  `player.life >= lifeAtLeast`. */
    lifeAtLeast?: number;
}

// --- Matchable entity shapes ---

/** Structurally-typed permanent view used by `matchesPermanentFilter`.
 *  `CardInstanceState` (engine), `PermanentView` (static effects), and
 *  hand-rolled test fixtures all satisfy this shape — keep the surface narrow
 *  so call sites don't need to hydrate fields the filter doesn't read.
 *  `colors` is optional: callers that use `PermanentFilter.colors` must
 *  populate it (derive via `getColorsFromCost` against the card def). */
export interface MatchablePermanent {
    id: string;
    /** Live printed name (CR 201.2). Optional: callers that use
     *  `PermanentFilter.name` must populate it; absent → a name filter fails
     *  closed (matches nothing). */
    name?: string;
    types: ReadonlyArray<CardType | string>;
    subtypes: ReadonlyArray<string>;
    /** Live supertypes (CR 205.4a). Optional: callers that use
     *  `PermanentFilter.supertypes` must populate it from the live snow status
     *  (`hasSnowSupertype`) since the printed value alone misses Melting /
     *  Arcum's Weathervane mutations. */
    supertypes?: ReadonlyArray<string>;
    staticAbilities: ReadonlyArray<string>;
    controllerId?: string;
    isToken?: boolean;
    /** Entered-the-battlefield-this-turn flag (CR 400.7, issue #1458) — true
     *  iff the permanent entered the battlefield during the CURRENT turn
     *  (the engine's `enteredOnTurn` on `CardInstanceState`, stamped by
     *  `markEnteredThisTurn`, compared against `GameState.turn` — not
     *  `isSummoningSick`, which outlives the turn and survives a control
     *  change). Read by `PermanentFilter.enteredThisTurn`. Callers that use that
     *  filter must populate this field; a caller that doesn't leaves it
     *  undefined (fails closed, mirroring every other optional field here,
     *  e.g. `isToken`). */
    enteredThisTurn?: boolean;
    /** Control-continuity flag — true iff the permanent's current controller
     *  has controlled it since the beginning of the CURRENT turn (the engine's
     *  `hasControlledSinceTurnStart`, `convex/gre/controlContinuity.ts`). Read
     *  by `PermanentFilter.controlledSinceTurnStart`. Callers that use that
     *  filter must populate this field; a caller that doesn't leaves it
     *  undefined, which fails CLOSED against a `true` filter — the safe
     *  direction for a restriction ("a creature you have controlled since…"
     *  narrows what may be sacrificed). */
    controlledSinceTurnStart?: boolean;
    colors?: ReadonlyArray<Color>;
    /** CR 301.5a — whether an Equipment is attached to this permanent, from
     *  `isEquippedOnBoard`. Read by `PermanentFilter.equipped`; absent → that
     *  filter fails closed. */
    equipped?: boolean;
    /** Counters on the permanent by kind (CR 122.1). Read by
     *  `PermanentFilter.hasCounter`; absent → that filter fails closed. */
    counters?: Readonly<Record<string, number>>;
    power?: number;
    toughness?: number;
    /** Mana value (CR 202.3), `{X}` as 0 off the stack (CR 202.3e). Read by
     *  `PermanentFilter.manaValueAtLeast`; absent → that filter fails closed. */
    manaValue?: number;
    isAttacking?: boolean;
    isBlocking?: boolean;
    isTapped?: boolean;
    /** CR 702.171b — the saddled designation. Read by
     *  `PermanentFilter.saddled`. */
    saddled?: boolean;
    /** CR 702.185a — the permanent's spell was cast for its warp cost. Read by
     *  `PermanentFilter.warped`. */
    warped?: boolean;
    /** Instance id of the permanent that created this token (CR 111). Read by
     *  `PermanentFilter.createdBy`. Undefined for non-tokens and tokens with no
     *  provenance link. */
    createdBy?: string;
}

/** Structurally-typed view of a `SpellCastEvent` for `matchesSpellFilter`. */
export interface MatchableSpell {
    types: ReadonlyArray<CardType>;
    subtypes: ReadonlyArray<string>;
    colors: ReadonlyArray<Color>;
    /** CR 202.3e — the spell's mana value on the stack, when the caller knows
     *  it (`SpellCastEvent.spellManaValue`). */
    manaValue?: number;
}

/** Structurally-typed description of a damage source for
 *  `matchesDamageSourceFilter`. Mirrors the `describeDamageSource` return
 *  shape plus the source's controller and subtypes. */
export interface MatchableDamageSource {
    types: ReadonlyArray<CardType>;
    subtypes: ReadonlyArray<string>;
    colors: ReadonlyArray<Color>;
    staticAbilities: ReadonlyArray<string>;
    /** Controller of the damage source at the event time (CR 109.5). Used by
     *  `controllerRelation` checks. */
    controllerId?: string;
    /** Instance id of the source (battlefield permanent or stack item). Used
     *  by `controllerRelation: "self"` checks. */
    instanceId?: string;
}

/** Structurally-typed view of a player for `matchesPlayerFilter`. */
export interface MatchablePlayer {
    id: string;
    life: number;
}

// --- Matchers ---

function asArray<T>(value: T | ReadonlyArray<T> | undefined): readonly T[] {
    if (value === undefined) return [];
    return Array.isArray(value) ? value : [value as T];
}

/** Whether `filter` bounds POWER (`powerAtLeast` / `powerAtMost`), directly or
 *  inside an `any` clause (issue #9480). A battlefield scan supplies the
 *  layer-7 effective power (CR 613.4) only when this holds, so the common
 *  power-free scan pays no layer pass. */
export function permanentFilterReadsPower(filter: PermanentFilter): boolean {
    return (
        filter.powerAtLeast !== undefined ||
        filter.powerAtMost !== undefined ||
        (filter.any?.some(permanentFilterReadsPower) ?? false)
    );
}

/** The toughness twin of `permanentFilterReadsPower`: whether `filter` bounds
 *  TOUGHNESS (`toughnessAtLeast` / `toughnessAtMost`), directly or inside an
 *  `any` clause, so a battlefield scan supplies the layer-7 effective
 *  toughness (CR 613.4) only when it is read. */
export function permanentFilterReadsToughness(
    filter: PermanentFilter
): boolean {
    return (
        filter.toughnessAtLeast !== undefined ||
        filter.toughnessAtMost !== undefined ||
        (filter.any?.some(permanentFilterReadsToughness) ?? false)
    );
}

/** Whether `filter` reads the permanent's supertypes (CR 205.4a) anywhere, its
 *  `any` clauses included. A live instance carries no `supertypes` field, so a
 *  count derives them only when this holds and the common scan allocates
 *  nothing. */
export function permanentFilterReadsSupertypes(
    filter: PermanentFilter
): boolean {
    return (
        filter.supertypes !== undefined ||
        filter.excludeSupertypes !== undefined ||
        (filter.any?.some(permanentFilterReadsSupertypes) ?? false)
    );
}

/** Whether `filter` asks `equipped` anywhere, its `any` clauses included — so
 *  a caller pays the board scan `isEquippedOnBoard` costs only when it does. */
export function permanentFilterReadsEquipped(filter: PermanentFilter): boolean {
    return (
        filter.equipped !== undefined ||
        (filter.any?.some(permanentFilterReadsEquipped) ?? false)
    );
}

/** CR 301.5a — whether an Equipment on `board` is attached to `permanentId`.
 *  The attachment is recorded on the Equipment (`attachedTo`), so the answer
 *  is a board read; the Equipment subtype is the live one (CR 301.5c — an
 *  Equipment that loses the subtype can't equip), and an Aura is not one. */
export function isEquippedOnBoard(
    board: {
        readonly players: ReadonlyArray<{
            readonly battlefield: ReadonlyArray<{
                readonly attachedTo?: string;
                readonly subtypes: ReadonlyArray<string>;
            }>;
        }>;
    },
    permanentId: string
): boolean {
    const players = board.players;
    for (let i = 0; i < players.length; i++) {
        const battlefield = players[i].battlefield;
        for (let j = 0; j < battlefield.length; j++) {
            const permanent = battlefield[j];
            if (
                permanent.attachedTo === permanentId &&
                permanent.subtypes.includes("Equipment")
            )
                return true;
        }
    }
    return false;
}

/** Returns true if every constraint in `filter` is satisfied by `card`.
 *  Omitted fields don't constrain (AND semantics across fields, OR semantics
 *  within multi-value fields like `types` / `subtypes` / `colors`). Pure:
 *  reads only the supplied entity and context. */
export function matchesPermanentFilter(
    card: MatchablePermanent,
    filter: PermanentFilter,
    ctx?: FilterMatchContext
): boolean {
    if (filter.name !== undefined && card.name !== filter.name) {
        return false;
    }
    if (filter.types !== undefined) {
        const types = asArray(filter.types);
        if (!types.some((t) => card.types.includes(t))) return false;
    }
    if (filter.requireTypes !== undefined) {
        const required = asArray(filter.requireTypes);
        if (!required.every((t) => card.types.includes(t))) return false;
    }
    if (filter.excludeTypes !== undefined) {
        const excluded = asArray(filter.excludeTypes);
        if (excluded.some((t) => card.types.includes(t))) return false;
    }
    if (filter.subtypes !== undefined) {
        const subtypes = asArray(filter.subtypes);
        if (!subtypes.some((s) => card.subtypes.includes(s))) return false;
    }
    if (filter.excludeSubtypes !== undefined) {
        const excluded = asArray(filter.excludeSubtypes);
        if (excluded.some((s) => card.subtypes.includes(s))) return false;
    }
    if (filter.supertypes !== undefined) {
        const supertypes = asArray(filter.supertypes);
        // CR 205.4a — "a snow land" requires ALL listed supertypes. Prefer the
        // card's own live supertypes; else resolve via the injected
        // `supertypesOf` (snow-aware). Absent both → fail closed.
        const have = card.supertypes ?? ctx?.supertypesOf?.(card) ?? [];
        if (!supertypes.every((s) => have.includes(s))) return false;
    }
    if (filter.excludeSupertypes !== undefined) {
        const excluded = asArray(filter.excludeSupertypes);
        // CR 205.4a — "nonbasic land" fails if the card has ANY listed
        // supertype. Same live-supertype resolution as `supertypes`.
        const have = card.supertypes ?? ctx?.supertypesOf?.(card) ?? [];
        if (excluded.some((s) => have.includes(s))) return false;
    }
    if (
        filter.requireAbility !== undefined &&
        !hasKeywordAbility(card.staticAbilities, filter.requireAbility)
    ) {
        return false;
    }
    if (
        filter.excludeAbility !== undefined &&
        hasKeywordAbility(card.staticAbilities, filter.excludeAbility)
    ) {
        return false;
    }
    if (filter.isToken !== undefined) {
        const cardIsToken = card.isToken === true;
        if (filter.isToken !== cardIsToken) return false;
    }
    // CR 400.7 (issue #1458) — "entered the battlefield this turn", read off
    // the real per-permanent entry stamp. Mirrors `isToken`'s exact
    // boolean-equality shape.
    if (filter.enteredThisTurn !== undefined) {
        const cardEnteredThisTurn = card.enteredThisTurn === true;
        if (filter.enteredThisTurn !== cardEnteredThisTurn) return false;
    }
    // "…that they controlled since the beginning of the turn" — same
    // boolean-equality shape; an unpopulated field reads false and so fails
    // closed against `true` (see `MatchablePermanent.controlledSinceTurnStart`).
    if (filter.controlledSinceTurnStart !== undefined) {
        const held = card.controlledSinceTurnStart === true;
        if (filter.controlledSinceTurnStart !== held) return false;
    }
    if (filter.isAttacking !== undefined) {
        const cardIsAttacking = card.isAttacking === true;
        if (filter.isAttacking !== cardIsAttacking) return false;
    }
    if (filter.isBlocking !== undefined) {
        const cardIsBlocking = card.isBlocking === true;
        if (filter.isBlocking !== cardIsBlocking) return false;
    }
    if (filter.tapped !== undefined) {
        const cardIsTapped = card.isTapped === true;
        if (filter.tapped !== cardIsTapped) return false;
    }
    if (filter.saddled !== undefined) {
        const cardIsSaddled = card.saddled === true;
        if (filter.saddled !== cardIsSaddled) return false;
    }
    if (filter.warped !== undefined) {
        const cardIsWarped = card.warped === true;
        if (filter.warped !== cardIsWarped) return false;
    }
    if (filter.createdBy !== undefined && card.createdBy !== filter.createdBy) {
        return false;
    }
    if (
        filter.excludeInstanceIds !== undefined &&
        filter.excludeInstanceIds.includes(card.id)
    ) {
        return false;
    }
    // CR 109.2 — "another <filter>" (issue #2367). Deliberately fail-CLOSED:
    // without `ctx.selfInstanceId` there is no source to exclude, so the SAFE
    // reading is "nothing matches" (the ability reads as unactivatable) rather
    // than "no constraint" (the source is offered as a legal payment for its
    // own cost). See the field's own doc comment on `PermanentFilter`.
    if (filter.excludeSource === true) {
        if (ctx?.selfInstanceId === undefined) return false;
        if (card.id === ctx.selfInstanceId) return false;
    }
    // CR 303.4b — "enchanted creature": only the source's own host qualifies.
    if (filter.hostOfSource === true) {
        if (ctx?.selfAttachedToId === undefined) return false;
        if (card.id !== ctx.selfAttachedToId) return false;
    }
    if (
        filter.instanceIds !== undefined &&
        !filter.instanceIds.includes(card.id)
    ) {
        return false;
    }
    if (filter.colors !== undefined) {
        const wanted = asArray(filter.colors);
        const have = card.colors ?? [];
        if (!wanted.some((c) => have.includes(c))) return false;
    }
    // CR 105.2 — the negative of `colors`; a colourless permanent (CR 105.2c)
    // has none of the excluded colours and passes.
    if (filter.excludeColors !== undefined) {
        const excluded = asArray(filter.excludeColors);
        const have = card.colors ?? [];
        if (excluded.some((c) => have.includes(c))) return false;
    }
    // CR 105.4 + CR 614.12a — the colour the source chose as it entered.
    if (filter.colorChosenBySource === true) {
        const chosen = ctx?.selfChosenColors ?? [];
        const have = card.colors ?? [];
        if (!chosen.some((c) => have.includes(c))) return false;
    }
    // CR 607.2d — the creature type the source chose as it entered.
    if (filter.subtypeChosenBySource === true) {
        const chosen = ctx?.selfChosenSubtypes ?? [];
        if (!chosen.some((s) => card.subtypes.includes(s))) return false;
    }
    // CR 607.2d + CR 709.4a — the card name the source chose.
    if (filter.nameChosenBySource === true) {
        const chosen = ctx?.selfChosenName;
        if (chosen === undefined || ctx?.hasName?.(card, chosen) !== true)
            return false;
    }
    // CR 301.5a — an Equipment attached. Strict equality: an unanswered read
    // (`undefined`) matches neither `true` nor `false`, so it fails closed.
    if (filter.equipped !== undefined && card.equipped !== filter.equipped) {
        return false;
    }
    // CR 122.1 — a counter of the named kind, or of any, on the permanent.
    if (filter.hasCounter !== undefined) {
        const { type } = filter.hasCounter;
        const held = card.counters ?? {};
        if (
            type !== undefined
                ? (held[type] ?? 0) < 1
                : !Object.values(held).some((n) => n > 0)
        )
            return false;
    }
    // CR 105.2b (issue #3837) — how MANY colors, not which. An absent colour
    // list counts as zero (CR 105.2c colourless), so the bound fails closed.
    if (filter.colorCountAtLeast !== undefined) {
        if ((card.colors ?? []).length < filter.colorCountAtLeast) return false;
    }
    if (filter.powerAtLeast !== undefined) {
        if (card.power === undefined) return false;
        if (card.power < filter.powerAtLeast) return false;
    }
    if (filter.powerAtMost !== undefined) {
        if (card.power === undefined) return false;
        if (card.power > filter.powerAtMost) return false;
    }
    // CR 202.3 — mana value floor; absent value fails closed.
    if (filter.manaValueAtLeast !== undefined) {
        if (card.manaValue === undefined) return false;
        if (card.manaValue < filter.manaValueAtLeast) return false;
    }
    if (filter.manaValueAtMost !== undefined) {
        if (card.manaValue === undefined) return false;
        if (card.manaValue > filter.manaValueAtMost) return false;
    }
    if (filter.manaValueEquals !== undefined) {
        if (card.manaValue === undefined) return false;
        if (card.manaValue !== filter.manaValueEquals) return false;
    }
    if (filter.toughnessAtLeast !== undefined) {
        if (card.toughness === undefined) return false;
        if (card.toughness < filter.toughnessAtLeast) return false;
    }
    if (filter.toughnessAtMost !== undefined) {
        if (card.toughness === undefined) return false;
        if (card.toughness > filter.toughnessAtMost) return false;
    }
    if (filter.toughnessGreaterThanPower === true) {
        if (card.power === undefined || card.toughness === undefined)
            return false;
        if (card.toughness <= card.power) return false;
    }
    if (
        filter.controllerRelation !== undefined &&
        filter.controllerRelation !== "any"
    ) {
        if (!matchesControllerRelation(filter.controllerRelation, card, ctx)) {
            return false;
        }
    }
    // issue #897 — OR ACROSS filter dimensions. Every other field above is
    // ANDed; `any` is the one disjunctive clause list this filter supports.
    // Recurses through this same matcher (each clause is a full AND-of-fields
    // `PermanentFilter`), threading the same `ctx` so a clause's own
    // `controllerRelation` still resolves. A filter carrying ONLY `any` must
    // NOT fail open (match everything) — this check is what enforces that.
    if (
        filter.any !== undefined &&
        !filter.any.some((clause) => matchesPermanentFilter(card, clause, ctx))
    ) {
        return false;
    }
    return true;
}

/** Bakes a filter's `excludeSource` flag (CR 109.2, issue #2367) into a
 *  concrete `excludeInstanceIds` entry, returning a filter that needs no
 *  `FilterMatchContext` to mean the same thing. Identity (same object) when the
 *  filter carries no `excludeSource`.
 *
 *  Used where the filter STOPS being read against a live source and starts
 *  being DATA that travels: `SacrificeRequirement.filter` is built once at
 *  activation announcement (`buildActivationSacrificeSelection`), persisted on
 *  `pendingActivation`, and then re-read by a dozen consumers that never see
 *  the source again — `sacrificeCandidates`, `autoResolveFungible`,
 *  `isSacrificeCandidateLegal`, `legalActions`, the bot's Brain, and the client
 *  battlefield picker's own mirror. Resolving once at the build point is what
 *  keeps every one of them correct without threading a source id through all of
 *  them; the matcher's fail-closed branch is what makes forgetting to resolve
 *  safe. Mirrors `toPermanentFilter`'s identical `excludeSource` →
 *  `excludeInstanceIds` lowering in the effect interpreter. */
export function resolveExcludeSource(
    filter: PermanentFilter,
    selfInstanceId: string
): PermanentFilter {
    if (filter.excludeSource !== true) return filter;
    const { excludeSource: _excludeSource, ...rest } = filter;
    void _excludeSource;
    return {
        ...rest,
        excludeInstanceIds: (filter.excludeInstanceIds ?? []).concat([
            selfInstanceId,
        ]),
    };
}

/** Bakes a filter's `hostOfSource` flag (CR 303.4b) into a concrete
 *  `instanceIds` entry, returning a filter that needs no `FilterMatchContext`
 *  to mean the same thing — the twin of `resolveExcludeSource`, applied at the
 *  same build point (`buildActivationSacrificeSelection`) for the same reason:
 *  past it the filter is persisted data that its readers re-scan without the
 *  source. An unattached source (`hostId` undefined) bakes an EMPTY id set,
 *  which matches nothing — the fail-closed direction. Identity when the filter
 *  carries no `hostOfSource`. */
export function resolveHostOfSource(
    filter: PermanentFilter,
    hostId: string | undefined
): PermanentFilter {
    if (filter.hostOfSource !== true) return filter;
    const { hostOfSource: _hostOfSource, ...rest } = filter;
    void _hostOfSource;
    const ids =
        hostId === undefined
            ? []
            : (filter.instanceIds ?? [hostId]).filter((id) => id === hostId);
    return { ...rest, instanceIds: ids };
}

function matchesControllerRelation(
    relation: "self" | "you" | "opponents",
    entity: { id?: string; instanceId?: string; controllerId?: string },
    ctx: FilterMatchContext | undefined
): boolean {
    if (relation === "self") {
        const target = ctx?.selfInstanceId;
        if (target === undefined) return false;
        const candidate = entity.id ?? entity.instanceId;
        return candidate === target;
    }
    const self = ctx?.selfControllerId;
    if (self === undefined || entity.controllerId === undefined) return false;
    if (relation === "you") return entity.controllerId === self;
    return entity.controllerId !== self;
}

/** Returns true if every constraint in `filter` matches `spell`. Pure. */
export function matchesSpellFilter(
    spell: MatchableSpell,
    filter: SpellFilter
): boolean {
    if (filter.types !== undefined) {
        const types = asArray(filter.types);
        if (!types.some((t) => spell.types.includes(t))) return false;
    }
    if (filter.excludeTypes !== undefined) {
        const excluded = asArray(filter.excludeTypes);
        if (excluded.some((t) => spell.types.includes(t))) return false;
    }
    if (filter.subtypes !== undefined) {
        const subtypes = asArray(filter.subtypes);
        if (!subtypes.some((s) => spell.subtypes.includes(s))) return false;
    }
    if (filter.colors !== undefined) {
        const wanted = asArray(filter.colors);
        if (!wanted.some((c) => spell.colors.includes(c))) return false;
    }
    // CR 105.2 — the negative of `colors`, same shape as `excludeTypes` above.
    if (filter.excludeColors !== undefined) {
        const excluded = asArray(filter.excludeColors);
        if (excluded.some((c) => spell.colors.includes(c))) return false;
    }
    // CR 105.2b — count the distinct colours among the five; the colourless
    // marker is no colour (CR 105.2c).
    if (
        filter.colorCountAtLeast !== undefined &&
        new Set(spell.colors.filter((c) => c !== "C")).size <
            filter.colorCountAtLeast
    ) {
        return false;
    }
    // CR 202.3 — an unknown mana value fails the bound CLOSED.
    if (
        filter.manaValueAtLeast !== undefined &&
        (spell.manaValue === undefined ||
            spell.manaValue < filter.manaValueAtLeast)
    ) {
        return false;
    }
    if (
        filter.manaValueAtMost !== undefined &&
        (spell.manaValue === undefined ||
            spell.manaValue > filter.manaValueAtMost)
    ) {
        return false;
    }
    if (
        filter.any !== undefined &&
        !filter.any.some((clause) => matchesSpellFilter(spell, clause))
    ) {
        return false;
    }
    return true;
}

/** Returns true if every constraint in `filter` matches `source`. Pure. */
export function matchesDamageSourceFilter(
    source: MatchableDamageSource,
    filter: DamageSourceFilter,
    ctx?: FilterMatchContext
): boolean {
    if (filter.types !== undefined) {
        const types = asArray(filter.types);
        if (!types.some((t) => source.types.includes(t))) return false;
    }
    if (filter.subtypes !== undefined) {
        const subtypes = asArray(filter.subtypes);
        if (!subtypes.some((s) => source.subtypes.includes(s))) return false;
    }
    if (filter.colors !== undefined) {
        const wanted = asArray(filter.colors);
        if (!wanted.some((c) => source.colors.includes(c))) return false;
    }
    if (
        filter.requireAbility !== undefined &&
        !hasKeywordAbility(source.staticAbilities, filter.requireAbility)
    ) {
        return false;
    }
    if (
        filter.controllerRelation !== undefined &&
        filter.controllerRelation !== "any"
    ) {
        if (
            !matchesControllerRelation(filter.controllerRelation, source, ctx)
        ) {
            return false;
        }
    }
    return true;
}

/** Returns true if every constraint in `filter` matches `player`. Pure. */
export function matchesPlayerFilter(
    player: MatchablePlayer,
    filter: PlayerFilter,
    ctx?: FilterMatchContext
): boolean {
    if (filter.relation !== undefined && filter.relation !== "any") {
        if (!matchesPlayerRelation(filter.relation, player, ctx)) return false;
    }
    if (filter.lifeAtMost !== undefined && player.life > filter.lifeAtMost) {
        return false;
    }
    if (filter.lifeAtLeast !== undefined && player.life < filter.lifeAtLeast) {
        return false;
    }
    return true;
}

function matchesPlayerRelation(
    relation: "you" | "opponent" | "active" | "non-active" | "controller",
    player: MatchablePlayer,
    ctx: FilterMatchContext | undefined
): boolean {
    if (relation === "you" || relation === "controller") {
        const self = ctx?.selfControllerId;
        if (self === undefined) return false;
        return player.id === self;
    }
    if (relation === "opponent") {
        const self = ctx?.selfControllerId;
        if (self === undefined) return false;
        return player.id !== self;
    }
    const active = ctx?.activePlayerId;
    if (active === undefined) return false;
    if (relation === "active") return player.id === active;
    return player.id !== active;
}
