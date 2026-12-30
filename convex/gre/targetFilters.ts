/** Target-filter registry — the single compile-bound authority for target
 *  legality (ADR 0068, PRD #1407). **T1** (issue #1408) shipped the registry
 *  scaffold + the PERMANENT kind, folding in the existing
 *  `intrinsicPermanentTargetViolation` shared predicate. **T2** (issue
 *  #1409) added the SPELL kind: every filter previously validated
 *  inline, independently, by both `getLegalTargets`'s spell loop and
 *  `selectTarget`'s spell branch now routes through one `checks.spell` per
 *  descriptor. **T3** (issue #1410, this slice) adds the PLAYER kind
 *  (`controller` — seat relationship — and `playerAttackedThisTurn`, CR
 *  506.2) and the CARD kind (graveyard-card targets: `controller` — the
 *  graveyard's OWNER, not a card's own `controllerId`, which is not
 *  reliably reset off the battlefield — and `mvFilter`). Migrating the
 *  graveyard-card `controller` check also fixes a real latent divergence:
 *  `getLegalTargets`'s graveyard branch already honored `controller:
 *  "active"`, but `selectTarget`'s graveyard-card branch never implemented
 *  that case at all — exactly the Phelia bug class this registry exists to
 *  close, now closed for the last kind. **T4** (issue #1411, this slice) arms
 *  the compile-time forcing function: `REGISTRY` is now declared `satisfies
 *  Record<FilterKey, FilterDescriptor<unknown>>` where `FilterKey = keyof
 *  Omit<TargetRequirement, StructuralKey>` (see both types below). A new
 *  `TargetRequirement` field cannot be added without EITHER a `REGISTRY`
 *  entry (it's a filter) OR a `StructuralKey` addition with a one-line reason
 *  (it isn't) — `tsc` refuses to compile otherwise. The per-kind key lists
 *  (`PERMANENT_FILTER_KEYS`, `SPELL_FILTER_KEYS`, `PLAYER_FILTER_KEYS`,
 *  `CARD_FILTER_KEYS`) stay as explicit arrays — they encode CHECK ORDER
 *  (which filter's violation message wins when several fail), a property
 *  `keyof Omit<...>` cannot express since object-type key order is not part
 *  of TypeScript's type system.
 *
 *  **Lower once, check everywhere** (the whole point): `lower` resolves a
 *  `TargetRequirement` field to its `PendingTarget` carry value (X-resolution,
 *  `string | string[]` normalization) — that value IS the corresponding
 *  `PendingTarget` field. `getLegalTargets` lowers then runs `checks.permanent`
 *  / `checks.spell` per candidate; `selectTarget` (`game.ts`) runs the SAME
 *  check against the already-lowered `PendingTarget`. Offered set == accepted
 *  set by construction — there is no second implementation of any filter to
 *  drift (the Phelia bug class, `78c0279c`, and its spell-flavored twin
 *  closed by T2).
 *
 *  This module has NO dependency on `./rules` — `rules.ts` and `game.ts`
 *  import from here instead, so the dependency direction stays acyclic. The
 *  handful of low-level predicates the checks need (`hasColor`,
 *  `matchesMvFilter`, `resolveMvFilter`, `matchesBattlefieldController`,
 *  `mvOfStackItem`, `spellMatchesExcludeTypeFilter`,
 *  `spellMatchesCreaturePtFilter`, `spellWouldDestroyLandControlledBy`) moved
 *  here from `rules.ts`; `rules.ts` re-exports them for backward
 *  compatibility with existing callers/imports. */
import {
    colorCount,
    hasKeywordAbility as hasStaticKeyword,
} from "./hexproofQuality";
import { combatPartnerIds, findPermanent } from "./lookup";
import type {
    CardType,
    Color,
    CombatRole,
    ManaValueBound,
    TargetRequirement,
    TypeOrSubtypeFilter,
} from "../cards/types";
import type {
    CardInstanceState,
    GameState,
    PendingTarget,
    PlayerState,
    StackItem,
} from "./state/declarations";
import {
    STATIC_EFFECT_CTX,
    getEffectivePower,
    getEffectiveToughness,
} from "./layers";
import { hasSupertypeLive, type SupertypeView } from "./snow";
import { totalKickerCount } from "./kicker";
import {
    getProducibleColorsOnBoard,
    isLand,
    isSpellStackItem,
    manaValue,
    stackManaValue,
} from "./constants";
import {
    getInstanceManaCost,
    getPermanentManaValueCost,
    tryGetDefinition,
} from "../cards";
import { hasControlledSinceTurnStart } from "./controlContinuity";
import { countControlledMatching } from "../cards/controlledCount";
import type { PermanentView, TriggerStateView } from "../cards/types";
import { effectiveTriggeredAbilities } from "./copy";

// ─── Shared low-level predicates (moved from rules.ts) ──────────────────────

/** True if the permanent/stack item has at least one of the given color in
 *  its mana cost (CR 202.2). Used by TargetRequirement.colorFilter. */
export function hasColor(card: CardInstanceState, color: Color): boolean {
    return STATIC_EFFECT_CTX.getColors(card).includes(color);
}

/** Resolves a TargetRequirement.mvFilter's `"X"` / `"sourcePower"`
 *  placeholders against the announced chosenX / source's live effective power
 *  so downstream code only sees numeric bounds. `sourcePower` (issue #1378)
 *  is the announcing trigger/ability source's CURRENT effective power (CR
 *  613 layer 7c) — see the field's doc comment on `TargetRequirement.mvFilter`
 *  (`cards/types.ts`) for the CR 603.3d snapshot-timing rationale. Used by
 *  getLegalTargets and selectTarget validation. */
export function resolveMvFilter(
    filter: TargetRequirement["mvFilter"] | undefined,
    chosenX: number | undefined,
    sourcePower?: number
): { min?: number; max?: number; equals?: number } | undefined {
    if (!filter) return undefined;
    const resolveOne = (v: ManaValueBound | undefined): number | undefined => {
        if (v === undefined) return undefined;
        // Unbound source tally (no source to count on): no mana value is
        // negative (CR 202.3), so the filter matches nothing.
        if (typeof v === "object") return -1;
        if (v === "X") return chosenX ?? 0;
        if (v === "sourcePower") return sourcePower ?? 0;
        return v;
    };
    return {
        ...(filter.min !== undefined ? { min: resolveOne(filter.min)! } : {}),
        ...(filter.max !== undefined ? { max: resolveOne(filter.max)! } : {}),
        ...(filter.equals !== undefined
            ? { equals: resolveOne(filter.equals)! }
            : {}),
    };
}

/** Does `req` bound a mana value by a counter tally on the ability's source? */
export function hasSourceCounterBound(req: TargetRequirement): boolean {
    const f = req.mvFilter;
    if (f === undefined) return false;
    return [f.min, f.max, f.equals].some(
        (v) => typeof v === "object" && "sourceCounters" in v
    );
}

/** Does `req` bound a mana value by the life its controller gained this turn? */
export function hasLifeGainedBound(req: TargetRequirement): boolean {
    const f = req.mvFilter;
    if (f === undefined) return false;
    return [f.min, f.max, f.equals].some(
        (v) => typeof v === "object" && "lifeGainedThisTurn" in v
    );
}

/** CR 119.3 — replaces every `{ lifeGainedThisTurn }` bound of `req.mvFilter`
 *  with `gained`, the life the ability's controller has gained this turn, so
 *  every consumer reads a plain number. */
export function bindLifeGainedBounds(
    req: TargetRequirement,
    gained: number
): TargetRequirement {
    if (req.mvFilter === undefined || !hasLifeGainedBound(req)) return req;
    const bind = (v: ManaValueBound | undefined): ManaValueBound | undefined =>
        typeof v === "object" && "lifeGainedThisTurn" in v ? gained : v;
    const { min, max, equals } = req.mvFilter;
    return {
        ...req,
        mvFilter: {
            ...(min !== undefined ? { min: bind(min)! } : {}),
            ...(max !== undefined ? { max: bind(max)! } : {}),
            ...(equals !== undefined ? { equals: bind(equals)! } : {}),
        },
    };
}

/** Does `req` bound a mana value by a count of its controller's permanents? */
export function hasControlledCountBound(req: TargetRequirement): boolean {
    const f = req.mvFilter;
    if (f === undefined) return false;
    return [f.min, f.max, f.equals].some(
        (v) => typeof v === "object" && "controlledCount" in v
    );
}

/** CR 109.5 — replaces every `{ controlledCount }` bound of `req.mvFilter`
 *  with how many permanents `controllerId` ("you", the ability's controller)
 *  controls that its filter matches, read now through the one count every
 *  "you control" read uses (`countControlledMatching`). The source counts
 *  itself while it is on the battlefield; `sourceId` also anchors an "other"
 *  clause. */
export function bindControlledCountBounds(
    req: TargetRequirement,
    state: GameState,
    controllerId: string,
    sourceId: string | undefined
): TargetRequirement {
    if (req.mvFilter === undefined || !hasControlledCountBound(req)) return req;
    const player = state.players.find((p) => p.id === controllerId);
    const source = (sourceId !== undefined
        ? findPermanent(state, sourceId)
        : undefined) ?? { id: sourceId ?? "", controllerId };
    const bind = (v: ManaValueBound | undefined): ManaValueBound | undefined =>
        typeof v === "object" && "controlledCount" in v
            ? player === undefined
                ? 0
                : countControlledMatching(
                      player as unknown as TriggerStateView["players"][number],
                      v.controlledCount,
                      source as unknown as PermanentView,
                      Infinity,
                      state as unknown as TriggerStateView
                  )
            : v;
    const { min, max, equals } = req.mvFilter;
    return {
        ...req,
        mvFilter: {
            ...(min !== undefined ? { min: bind(min)! } : {}),
            ...(max !== undefined ? { max: bind(max)! } : {}),
            ...(equals !== undefined ? { equals: bind(equals)! } : {}),
        },
    };
}

/** CR 122.1 — replaces every `{ sourceCounters }` bound of `req.mvFilter` with
 *  the number of those counters the source carries, so every consumer reads a
 *  plain number. `counters` is the source's live record, or its last known one
 *  (CR 608.2h). */
export function bindSourceCounterBounds(
    req: TargetRequirement,
    counters: Readonly<Record<string, number>>
): TargetRequirement {
    if (req.mvFilter === undefined || !hasSourceCounterBound(req)) return req;
    const bind = (v: ManaValueBound | undefined): ManaValueBound | undefined =>
        typeof v === "object" && "sourceCounters" in v
            ? (counters[v.sourceCounters] ?? 0)
            : v;
    const { min, max, equals } = req.mvFilter;
    return {
        ...req,
        mvFilter: {
            ...(min !== undefined ? { min: bind(min)! } : {}),
            ...(max !== undefined ? { max: bind(max)! } : {}),
            ...(equals !== undefined ? { equals: bind(equals)! } : {}),
        },
    };
}

/** Computes mana value for a target lookup. For permanents on the
 *  battlefield, X-cost permanents currently report 0 for X (the chosen X
 *  is not persisted on the resulting permanent). */
function mvOfPermanent(card: CardInstanceState): number {
    return manaValue(getPermanentManaValueCost(card));
}

/** Computes mana value for a graveyard (or hand) card target lookup (CR
 *  202.3, Sevinne's Reclamation's "mana value 3 or less"). Unlike
 *  `mvOfPermanent`, reads through `getInstanceManaCost` (embedded-override
 *  aware) rather than the definition directly — the exact computation
 *  `getLegalTargets`'s pre-T3 graveyard branch used, preserved verbatim
 *  (ADR 0068 / issue #1410, T3). */
function mvOfCard(card: CardInstanceState): number {
    return manaValue(getInstanceManaCost(card));
}

/** Tests a resolved mvFilter against a target's mana value. Empty filter
 *  always matches; otherwise all declared bounds (min/max/equals) must hold. */
export function matchesMvFilter(
    filter: { min?: number; max?: number; equals?: number } | undefined,
    mv: number
): boolean {
    if (!filter) return true;
    if (filter.equals !== undefined && mv !== filter.equals) return false;
    if (filter.min !== undefined && mv < filter.min) return false;
    if (filter.max !== undefined && mv > filter.max) return false;
    return true;
}

/** Computes mana value for a stack item (spell or ability), X-inclusive
 *  (CR 202.3b — once on the stack, X is the chosen value, not 0). Used by
 *  TargetRequirement.mvFilter for `type: "spell"` targets. Moved from
 *  `rules.ts` (ADR 0068 / issue #1409, T2) so the spell mv computation lives
 *  alongside every other spell-target predicate; `rules.ts` no longer needs
 *  its own copy. */
export function mvOfStackItem(item: {
    card: unknown;
    chosenX?: number;
}): number {
    const cardId = (item.card as { id?: string }).id;
    const def = cardId ? tryGetDefinition(cardId) : undefined;
    return stackManaValue(def?.manaCost, item.chosenX);
}

/** CR 114.1 — Spell Pierce's "target noncreature spell": true when `item` is
 *  a legal spell target under `excludeTypes` (an ability never qualifies; an
 *  actual spell must match NONE of the given card types). An
 *  undefined/empty filter always passes. Shared by `getLegalTargets`'s spell
 *  loop and `selectTarget`'s server-side validation (game.ts) — one
 *  predicate, two call sites (issue #683). Moved from `rules.ts` (ADR 0068 /
 *  issue #1409, T2) to become the `spellExcludeTypeFilter` registry check;
 *  `rules.ts` re-exports it for backward compatibility. */
export function spellMatchesExcludeTypeFilter(
    item: StackItem,
    excludeTypes: ReadonlyArray<CardType> | undefined
): boolean {
    if (!excludeTypes || excludeTypes.length === 0) return true;
    // CR 112.1 — an ability on the stack is not a spell (shared discriminator).
    if (!isSpellStackItem(item)) return false;
    return !excludeTypes.some((t) => item.types.includes(t));
}

/** CR 114.1 + 208.2 — Stern Scolding's "target creature spell with power or
 *  toughness N or less": true when `item` is a legal spell target under
 *  `filter` (an ability never qualifies; the spell must be a creature spell
 *  whose power OR toughness, as printed on the card, is at most the given
 *  number). An undefined filter always passes. Shared by `getLegalTargets`'s
 *  spell loop and `selectTarget`'s server-side validation (issue #683).
 *  Moved from `rules.ts` (ADR 0068 / issue #1409, T2) to become the
 *  `spellCreaturePtFilter` registry check; `rules.ts` re-exports it. */
export function spellMatchesCreaturePtFilter(
    item: StackItem,
    filter: { maxPowerOrToughness: number } | undefined
): boolean {
    if (!filter) return true;
    // CR 112.1 — an ability on the stack is not a spell (shared discriminator).
    if (!isSpellStackItem(item)) return false;
    if (!item.types.includes("Creature")) return false;
    const max = filter.maxPowerOrToughness;
    const powerOk = item.power !== undefined && item.power <= max;
    const toughnessOk = item.toughness !== undefined && item.toughness <= max;
    return powerOk || toughnessOk;
}

/** CR 114.1 + 701.8 — would the spell `item` on the stack destroy a land that
 *  `playerId` controls? Inspects the spell DECLARATIVELY (never runs its
 *  imperative `resolve()`): a single-target `effect: "destroy-target"` whose
 *  chosen permanent target is a land controlled by `playerId`, or a mass
 *  land-destruction spell flagged `destroysAllLands` while `playerId` controls
 *  at least one land. Abilities on the stack are not spells and never qualify.
 *  Reusable predicate (not Equinox-specific) — drives the
 *  `spellWouldDestroyLandYouControl` spell-target filter. Per the Legends
 *  rulings, only DIRECT destruction counts (damage-to-animated-land,
 *  sacrifice, and random/indirect destruction are excluded by construction —
 *  they aren't `destroy-target`/`destroysAllLands`). Moved from `rules.ts`
 *  (ADR 0068 / issue #1409, T2); `rules.ts` re-exports it for backward
 *  compatibility. */
export function spellWouldDestroyLandControlledBy(
    state: GameState,
    item: StackItem,
    playerId: string
): boolean {
    // CR 112.1 — an activated/triggered/delayed ability on the stack is not a
    // spell (shared discriminator).
    if (!isSpellStackItem(item)) return false;
    const cardId = (item.card as { id?: string }).id;
    const def = cardId ? tryGetDefinition(cardId) : undefined;
    if (!def) return false;

    const controlsALand = state.players
        .find((p) => p.id === playerId)
        ?.battlefield.some((c) => isLand(c) && c.controllerId === playerId);

    // Mass land destruction (Armageddon): destroys every land in play, so it
    // destroys the activator's land iff they control any land at all.
    if (def.destroysAllLands) return !!controlsALand;

    // Single-target "Destroy target land" (Stone Rain / Sinkhole / Ice Storm):
    // qualifies iff one of the chosen targets is a land this player controls.
    // Both declarative authoring modes qualify: the `effect: "destroy-target"`
    // shorthand and an Effect Script carrying a `destroy` Op (ADR 0045).
    if (
        def.effect === "destroy-target" ||
        def.effects?.some((op) => op.op === "destroy")
    ) {
        const tList = item.targets ?? [];
        for (let i = 0; i < tList.length; i++) {
            const t = tList[i];
            if (t.type !== "permanent") continue;
            const pList = state.players;
            for (let j = 0; j < pList.length; j++) {
                const p = pList[j];
                const perm = p.battlefield.find((c) => c.id === t.id);
                if (perm && isLand(perm) && perm.controllerId === playerId) {
                    return true;
                }
            }
        }
    }
    return false;
}

/** CR 109.3 / 102.1 — the single authority on a battlefield/permanent target's
 *  controller-relationship filter (`TargetRequirement.controller`). Both
 *  `getLegalTargets` (which permanents may be offered) and the `selectTarget`
 *  mutation's permanent branch (which permanents the server will accept —
 *  anti-spoof) route through this predicate so the two can never disagree.
 *
 *  - `"you"`      — the permanent's controller is the chooser (Simulacrum).
 *  - `"opponent"` — the controller is NOT the chooser (Nettling Imp). A missing
 *                   `chooserId` can never satisfy this.
 *  - `"active"`   — the controller is the active player regardless of who is
 *                   choosing (Arcum's Whistle).
 *  - `"any"` / undefined — no controller restriction. */
export function matchesBattlefieldController(
    controllerId: string,
    chooserId: string | undefined,
    activePlayerId: string,
    filter: TargetRequirement["controller"]
): boolean {
    switch (filter ?? "any") {
        case "you":
            return chooserId !== undefined && controllerId === chooserId;
        case "opponent":
            return chooserId !== undefined && controllerId !== chooserId;
        case "active":
            return controllerId === activePlayerId;
        case "any":
            return true;
    }
}

/** `T | T[] | undefined` → `T[] | undefined` normalization shared by every
 *  `lower()` that accepts the shorthand-single-value authoring convenience,
 *  and the ONE place an empty array is collapsed: `[]` → `undefined` (filter
 *  skipped, as if the field were omitted). A `value.some(...)` predicate over
 *  `[]` is `false` and would reject every candidate; every other predicate is
 *  vacuously true over `[]`, so collapsing is behaviour-neutral for them. */
export function shorthandArray<T>(
    v: T | readonly T[] | undefined
): T[] | undefined {
    if (v === undefined) return undefined;
    const out = Array.isArray(v) ? (v as T[]) : [v as T];
    return out.length > 0 ? out : undefined;
}

// ─── Registry shape (ADR 0068) ──────────────────────────────────────────────

/** The four object kinds a `TargetRequirement` can resolve to. Only
 *  `"permanent"` has registry entries in T1 — spell/player/card land in
 *  T2/T3. */
export type TargetKind = "permanent" | "spell" | "player" | "card";

// ─── T4 keystone: the compile-time forcing function (ADR 0068, issue #1411) ─

/** The `TargetRequirement` fields that are NOT a per-candidate filter — they
 *  do not get a `REGISTRY` entry, and are excluded from `FilterKey` below by
 *  `Omit`. Every one of them is here because it fails the same test: it
 *  is never passed to a `FilterDescriptor.checks` predicate against a
 *  candidate. Audited field-by-field against the CURRENT `TargetRequirement`
 *  (`cards/types.ts`) as part of this slice — this list intentionally
 *  corrects the illustrative one sketched in ADR 0068's Decision section
 *  before the audit happened: `"min" | "max" | "equals"` are not top-level
 *  `TargetRequirement` keys at all (they exist only NESTED inside
 *  `mvFilter`/`powerFilter`/`toughnessFilter`/`count`, already covered by
 *  their PARENT filter's own descriptor), and `"zone"` — a REAL top-level
 *  key the ADR sketch omitted — belongs here instead. Adding a field to
 *  `TargetRequirement` forces a conscious choice: give it a `REGISTRY` entry
 *  (a filter), or add it here with a one-line reason (structural). There is
 *  no third option. */
type StructuralKey =
    // Declares which `TargetKind` branch even runs (permanent / spell /
    // player / card) — routing, not a predicate evaluated against one
    // candidate.
    | "type"
    // Cardinality of the selection (how many targets to choose) — not a
    // legality predicate on any single candidate.
    | "count"
    // Selects WHICH candidate population is queried (battlefield vs.
    // graveyard) — like `type`, this routes to an entirely different
    // site-selection branch (`getLegalTargets`/`selectTarget`) rather than
    // filtering candidates within one already-selected population.
    | "zone"
    // Divide-as-you-choose damage/counter BUDGET bookkeeping (CR 601.2d) —
    // an amount-assignment concern, not a target-legality predicate.
    | "divideAsChosen"
    // A directive read by `raiseTriggerTargetSelection` (`rules.ts`) that
    // tells it to APPEND the trigger source's id into `excludeInstanceIds`
    // (the real, registered filter) — never itself checked against a
    // candidate.
    | "excludeSource"
    // The same directive for the object the firing event is about, read by
    // `triggerTargetLegality` (`rules.ts`) into `excludeInstanceIds` — never
    // itself checked against a candidate.
    | "excludeEventObject"
    // A directive read by `triggerTargetLegality` (`rules.ts`), folding the
    // mana value of the object the firing event is about into `mvFilter`'s
    // `max` (the real, registered filter) — never itself checked against a
    // candidate.
    | "mvBelowEventObject"
    // CR 115.3 "another target" (issue #3236) — a directive read when the
    // target walk ADVANCES to this group (`advanceTargetGroupOrFinalize`,
    // `game.ts`), merging the earlier groups' picks into `excludeInstanceIds`
    // (the real, registered filter) — never itself checked against a
    // candidate.
    | "excludePriorTargets"
    // CR 601.2c (issue #2912) — a directive read when the target walk ADVANCES
    // to this group (`advanceTargetGroupOrFinalize`, `game.ts`), lowering the
    // earlier player pick into `zoneOwnerId` (the real, registered filter) —
    // never itself checked against a candidate.
    | "zoneOwnerOfPriorPlayerTarget"
    | "zoneOwnerOfPriorPermanentController"
    // CR 601.2c (issue #11230) — the battlefield sibling: lowered at the same
    // hand-off into `controlledByPlayerId` (the real, registered filter) —
    // never itself checked against a candidate.
    | "controlledByPriorTarget"
    // CR 702.33g / 601.2c (issue #4220) — a declaration read at ANNOUNCEMENT,
    // deciding whether this group is announced AT ALL on this cast
    // (`castAnnouncedTargetGroups`, `gre/kicker.ts`). A group it drops is
    // never opened, so no candidate is ever tested against it.
    | "announcedOnlyIfKicked"
    // A directive read by `raiseTriggerTargetSelection` that tells it to
    // dynamically POPULATE `spellTargetsInstanceIds` (the real, registered
    // filter) from the trigger source — never itself checked against a
    // candidate.
    | "spellTargetsSelfSource"
    // A directive read by `applySourceDirectives` (`rules.ts`) that BINDS the
    // source's instance id into `combatPartnerOf` (the real, registered
    // filter) — never itself checked against a candidate.
    | "combatPartnerOfSource"
    // A directive read by `powerFilterDescriptor.lower`, folding the source's
    // power into `powerFilter`'s `max` (the real, registered filter) — never
    // itself checked against a candidate.
    | "powerBelowSource";

/** The forcing function itself: every requirement-declared filter field,
 *  derived by omission rather than a hand-maintained list. `REGISTRY`
 *  (below) is declared `satisfies Record<FilterKey, FilterDescriptor<unknown>>`
 *  — this only compiles when EVERY member of `FilterKey` has an entry, so a
 *  filter field newly added to `TargetRequirement` without a matching
 *  registry entry (or a `StructuralKey` classification) fails `tsc`. This is
 *  the "cannot recur" guarantee the original Phelia fix (`78c0279c`) lacked:
 *  offered-set/accepted-set drift is now a compile error, not a runtime bug
 *  caught by author discipline. */
export type FilterKey = keyof Omit<TargetRequirement, StructuralKey>;

/** Context threaded into every `check`. Source-dependent (chooser/active
 *  player/source characteristics) so a filter's check can read them without
 *  each descriptor re-deriving them. */
export interface TargetFilterCtx {
    state: GameState;
    sourceColors: readonly Color[];
    sourceTypes: readonly CardType[];
    sourceSubtypes: readonly string[];
    chooserId?: string;
    activePlayerId: string;
    sourceIsSpell?: boolean;
    /** CR 601.2c (issue #1104) — the live controllerId of an ALREADY-CHOSEN
     *  sibling target under a `sameController`-constrained requirement
     *  (Barrin's Spite), or undefined when no sibling has been picked yet /
     *  the requirement isn't `sameController`-constrained / the sibling has
     *  since left the battlefield. Computed by the caller via
     *  `siblingControllerIdFor`, THREADED IN rather than derived here — the
     *  registry's per-candidate `checks.permanent` has no access to
     *  `selected`/`alreadySelected`, only this ctx. */
    siblingControllerId?: string;
    /** CR 601.2c (issue #14048) — the live controllers of the targets ALREADY
     *  chosen under a `differentControllers` requirement (Run Away Together),
     *  threaded in like `siblingControllerId` via `pickedControllerIdsFor`;
     *  undefined or empty when none is picked. */
    pickedControllerIds?: readonly string[];
    /** CR 115.5 — the id of the stack item whose targets are being chosen,
     *  when that item is already on the stack (`pendingTargetSelfStackItemId`,
     *  `gre/constants.ts`). `checkSpellTargetFilters` refuses that candidate:
     *  "A spell or ability on the stack is an illegal target for itself." */
    targetingStackItemId?: string;
}

/** One filter's full contract: `lower` resolves the requirement field to its
 *  carried value (the `PendingTarget` field), `checks` maps a `TargetKind` to
 *  the legality predicate for candidates of that kind. Loop semantics
 *  (identical at every call site): a filter whose lowered value is
 *  `undefined` is skipped; a filter whose value is present but whose
 *  candidate kind is absent from `checks` excludes that candidate. */
export interface FilterDescriptor<V> {
    /** Contract: a lowered value of `undefined` means "filter skipped"; an
     *  empty array is NEVER a legal carried value — collapse it through
     *  `shorthandArray` (guard: `targetFilterEmptyArray.test.ts`).
     *
     *  `sourcePower` (issue #1378) is the announcing trigger/ability source's
     *  live effective power, threaded through ONLY for `mvFilterDescriptor`'s
     *  `"sourcePower"` placeholder and `powerFilterDescriptor`'s
     *  `powerBelowSource` — every other descriptor ignores the extra argument
     *  (TS function-type compatibility permits a narrower-arity
     *  implementation). */
    lower(
        req: TargetRequirement,
        chosenX?: number,
        sourcePower?: number
    ): V | undefined;
    checks: Partial<{
        permanent: (
            candidate: CardInstanceState,
            value: V,
            ctx: TargetFilterCtx
        ) => string | null;
        spell: (
            candidate: StackItem,
            value: V,
            ctx: TargetFilterCtx
        ) => string | null;
        player: (
            candidate: PlayerState,
            value: V,
            ctx: TargetFilterCtx
        ) => string | null;
        // A "card" candidate is a graveyard/hand `CardInstanceState` — the
        // SAME shape a permanent uses, just living in a non-battlefield
        // zone (CR 109.2). `ownerId` (not `controllerId`, which is not
        // reliably reset once an object leaves the battlefield — CR 108.4 /
        // 110.2 controls the new-object rule) is what determines whose zone
        // array it sits in, and is what the `controller` check reads.
        card: (
            candidate: CardInstanceState,
            value: V,
            ctx: TargetFilterCtx
        ) => string | null;
    }>;
}

/** Identity helper that lets each descriptor be authored with its own
 *  strongly-typed `V` (inferred from the literal passed in) before being
 *  folded into the loosely-typed `REGISTRY` map below. */
function defineFilter<V>(d: FilterDescriptor<V>): FilterDescriptor<V> {
    return d;
}

// ─── T1 permanent-filter descriptors ────────────────────────────────────────
// One entry per filter currently covered by `intrinsicPermanentTargetViolation`
// (CR 109.1 / 115 / 202 / 205 / 613 / 701.26), plus `controller` (CR 109.3 /
// 102.1, via `matchesBattlefieldController`). Messages match the prior
// hand-written implementations verbatim — this is a behavior-preserving
// refactor, not a behavior change.

const controllerFilter = defineFilter<TargetRequirement["controller"]>({
    lower: (req) => req.controller,
    checks: {
        permanent: (card, value, ctx) => {
            if (
                matchesBattlefieldController(
                    card.controllerId,
                    ctx.chooserId,
                    ctx.activePlayerId,
                    value
                )
            ) {
                return null;
            }
            return value === "you"
                ? "Must target a permanent you control"
                : value === "opponent"
                  ? "Must target a permanent an opponent controls"
                  : "Must target a permanent the active player controls";
        },
        // CR 109.3 / 114.1 (Lutri, the Spellchaser — "target instant or
        // sorcery spell YOU CONTROL"): a stack item's "controller" is its
        // caster (`castById`). T2 (ADR 0068 / issue #1409) folds the spell
        // branch onto the SAME `matchesBattlefieldController` predicate the
        // permanent branch uses, so offered == accepted for spells too.
        spell: (item, value, ctx) => {
            if (
                matchesBattlefieldController(
                    item.castById,
                    ctx.chooserId,
                    ctx.activePlayerId,
                    value
                )
            ) {
                return null;
            }
            return value === "you"
                ? "Must target a spell you control"
                : value === "opponent"
                  ? "Must target a spell an opponent controls"
                  : "Must target a spell the active player controls";
        },
        // CR 115 (Word of Command's "target opponent") — a PLAYER candidate
        // IS the "controller" (there's no separate controller/owner split
        // for a player). T3 (ADR 0068 / issue #1410) folds the player branch
        // onto the SAME shared predicate.
        player: (player, value, ctx) => {
            if (
                matchesBattlefieldController(
                    player.id,
                    ctx.chooserId,
                    ctx.activePlayerId,
                    value
                )
            ) {
                return null;
            }
            return value === "you"
                ? "Must target yourself"
                : value === "opponent"
                  ? "Must target an opponent"
                  : "Must target the active player";
        },
        // CR 109.3 / 400.7 (Regrowth-style "target card in a graveyard"): a
        // graveyard card's controller-relationship filter is checked against
        // the GRAVEYARD'S OWNER (`ownerId` — whose zone array it sits in),
        // NOT the card's own `controllerId`, which is not reliably reset
        // once an object leaves the battlefield (CR 108.4 / 110.2 — only
        // battlefield/stack objects have a controller distinct from their
        // owner). T3 (ADR 0068 / issue #1410) folds the graveyard-card
        // branch onto the SAME shared predicate — this also fixes a real
        // latent divergence: `selectTarget`'s graveyard-card branch never
        // implemented `controller: "active"` at all, while `getLegalTargets`
        // already did.
        card: (card, value, ctx) => {
            if (
                matchesBattlefieldController(
                    card.ownerId,
                    ctx.chooserId,
                    ctx.activePlayerId,
                    value
                )
            ) {
                return null;
            }
            return value === "you"
                ? "Must target a card in your graveyard"
                : value === "opponent"
                  ? "Must target a card in opponent's graveyard"
                  : "Must target a card the active player owns";
        },
    },
});

// CR 108.3 — "you own": the permanent's owner is the chooser, whoever controls
// it. Permanent kind only (a graveyard card's owner is read by `controller`).
const ownerDescriptor = defineFilter<"you">({
    lower: (req) => req.owner,
    checks: {
        permanent: (card, _value, ctx) =>
            card.ownerId === ctx.chooserId
                ? null
                : "Must target a permanent you own",
    },
});

/** Whether a requirement names only its chooser's own objects — "you control"
 *  or "you own" (CR 108.3): nothing an opponent has by right. The AI's readers
 *  of "can this be aimed at the other side" ask this, never one field. */
export function namesOnlyYours(requirement: TargetRequirement): boolean {
    return requirement.controller === "you" || requirement.owner === "you";
}

// CR 205.3 — subtype filter ("target Mountains"): at least one present.
const subtypeFilterDescriptor = defineFilter<string[]>({
    lower: (req) => shorthandArray(req.subtypeFilter),
    checks: {
        permanent: (card, value) =>
            value.some((s) => card.subtypes.includes(s))
                ? null
                : `Target must be ${value.join(" or ")}`,
        // CR 205.3 / 400.7 (issue #1950 review, BLOCKER 2): a graveyard-zone
        // "target Zombie card" (Lord of the Undead) is a CARD-kind candidate,
        // not a permanent — before this the check simply didn't exist for
        // `card`, so `CARD_FILTER_KEYS` had no entry for `subtypeFilter` and
        // BOTH `getLegalTargets` (offered set) and `selectTarget` (accepted
        // set) silently ignored it, fail-open (`target_filter_single_authority`
        // rule — the offered and accepted sets must come from ONE registry
        // check, never a structural-only gate). Same predicate shape as the
        // `permanent` check above — `CardInstanceState.subtypes` is the same
        // field a graveyard card carries.
        card: (card, value) =>
            value.some((s) => card.subtypes.includes(s))
                ? null
                : `Target must be ${value.join(" or ")}`,
    },
});

/** The one reading of a type-or-subtype union ("creature or Vehicle"): the
 *  target filter below and the enchant clause (`hostMatchesEnchantRestriction`,
 *  `gre/state.ts`) both ask this, so what an Aura may target and what it may
 *  stay on cannot disagree (CR 702.5a). */
export function matchesTypeOrSubtype(
    card: Pick<CardInstanceState, "types" | "subtypes"> & SupertypeView,
    filter: TypeOrSubtypeFilter
): boolean {
    return (
        filter.types.some((t) => card.types.includes(t)) ||
        filter.subtypes.some((s) => card.subtypes.includes(s)) ||
        (filter.supertypes ?? []).some((s) => hasSupertypeLive(card, s))
    );
}

function typeOrSubtypeViolation(
    card: CardInstanceState,
    value: TypeOrSubtypeFilter
): string | null {
    return matchesTypeOrSubtype(card, value)
        ? null
        : `Target must be ${[...(value.supertypes ?? []), ...value.types, ...value.subtypes].join(" or ")}`;
}

const typeOrSubtypeFilterDescriptor = defineFilter<TypeOrSubtypeFilter>({
    lower: (req) => req.typeOrSubtypeFilter,
    checks: {
        permanent: typeOrSubtypeViolation,
        // CR 700.6 — a graveyard-zone "target historic card" is a CARD-kind
        // candidate; the union is read the same way a permanent's is, so the
        // offered and accepted sets share one check.
        card: typeOrSubtypeViolation,
    },
});

// CR 205.4a — live supertype filter ("target snow lands"): ALL present.
const supertypeFilterDescriptor = defineFilter<string[]>({
    lower: (req) => shorthandArray(req.supertypeFilter),
    checks: {
        permanent: (card, value) =>
            value.every((s) => hasSupertypeLive(card, s))
                ? null
                : `Target must be ${value.join(" and ")}`,
        // CR 205.4a — a graveyard-zone "target legendary creature card" is a
        // CARD-kind candidate; the supertype is read the same way a
        // permanent's is, so the offered and accepted sets share one check.
        card: (card, value) =>
            value.every((s) => hasSupertypeLive(card, s))
                ? null
                : `Target must be ${value.join(" and ")}`,
    },
});

// CR 205.4a / 106.7 — "target land that is snow or could produce {C}".
// The producible TYPES are read against the live board the check runs on
// (`ctx.state.players`), so the offered, accepted and client-highlighted sets
// agree; a permanent that is neither snow nor a source of that type fails.
const supertypeOrProducesFilterDescriptor = defineFilter<
    NonNullable<TargetRequirement["supertypeOrProducesFilter"]>
>({
    lower: (req) => req.supertypeOrProducesFilter,
    checks: {
        permanent: (card, value, ctx) => {
            if (hasSupertypeLive(card, value.supertype)) return null;
            const produced = getProducibleColorsOnBoard(
                card,
                ctx.state.players.map((p) => ({
                    playerId: p.id,
                    battlefield: p.battlefield,
                })),
                0,
                true
            );
            return produced.has(value.produces)
                ? null
                : `Target must be ${value.supertype.toLowerCase()} or able to produce {${value.produces}}`;
        },
    },
});

// CR 205.4a — negative supertype filter ("target nonbasic land").
const excludeSupertypesDescriptor = defineFilter<string[]>({
    lower: (req) => shorthandArray(req.excludeSupertypes),
    checks: {
        permanent: (card, value) =>
            value.some((s) => hasSupertypeLive(card, s))
                ? `Target must not be ${value.join(" or ")}`
                : null,
        // CR 205.4a — a graveyard-zone "target card other than a basic land
        // card" is a CARD-kind candidate; the supertype is read the same way a
        // permanent's is, so the offered and accepted sets share one check.
        card: (card, value) =>
            value.some((s) => hasSupertypeLive(card, s))
                ? `Target must not be ${value.join(" or ")}`
                : null,
    },
});

// CR 109.1 — type-exclude filter ("nonland permanent", "nonartifact").
// Also checked for a CARD-kind (graveyard/hand) candidate (issue #1378, T3
// follow-up): a graveyard-zone `targetRequirement` has no negation on its own
// STRUCTURAL `type` field (a plain OR-membership test — CR 300.1's dual-typed
// permanents, e.g. a land Creature, would otherwise slip past a POSITIVE
// "Creature"/"Artifact"/... list even under a "nonland" restriction), so
// `excludeTypes: "Land"` needs the SAME registry gate here that it already has
// for `checks.permanent` — the Phelia "nonland permanent" idiom (Guardian
// Scalelord's graveyard reanimation target) only works catalogue-wide once a
// `card` candidate can be excluded by type too.
const excludeTypesDescriptor = defineFilter<CardType[]>({
    lower: (req) => shorthandArray(req.excludeTypes),
    checks: {
        permanent: (card, value) =>
            value.some((t) => card.types.includes(t))
                ? `Target must not be ${value.join(" or ")}`
                : null,
        card: (card, value) =>
            value.some((t) => card.types.includes(t))
                ? `Target must not be ${value.join(" or ")}`
                : null,
    },
});

// CR 205.2b — "target artifact creature": the permanent has EVERY listed card
// type, read off its live `types` exactly as `excludeTypes` reads them. The
// conjunction `TargetRequirement.type` cannot express (its array is a union).
const requireTypesDescriptor = defineFilter<CardType[]>({
    lower: (req) => shorthandArray(req.requireTypes),
    checks: {
        permanent: (card, value) =>
            value.every((t) => card.types.includes(t))
                ? null
                : `Target must be ${value.join(" and ")}`,
    },
});

// CR 111.5 — token-ness filter ("target nontoken creature", Dance of Many /
// Satya, Aetherflux Genius, issue #1195). Exact-match, mirroring
// `PermanentFilter.isToken` / `EffectCardFilter.isToken`'s own semantics:
// `true` keeps only tokens, `false` keeps only nontoken permanents.
const isTokenDescriptor = defineFilter<boolean>({
    lower: (req) => req.isToken,
    checks: {
        permanent: (card, value) =>
            (card.isToken === true) === value
                ? null
                : `Target must ${value ? "" : "not "}be a token`,
    },
});

// CR 120.3 — "target creature … that was dealt damage this turn": any source
// dealt it damage, whatever the result (marked, or -1/-1 counters for infect
// and wither). Reads the turn-scoped `damagedBySources` history every damage
// sink appends to, never `damageMarked`, which regeneration clears (CR
// 701.19a); a permanent that changed zones is a new object with none (CR
// 400.7).
const dealtDamageThisTurnDescriptor = defineFilter<true>({
    lower: (req) => req.dealtDamageThisTurn,
    checks: {
        permanent: (card) =>
            (card.damagedBySources?.length ?? 0) > 0
                ? null
                : "Must target a permanent dealt damage this turn",
    },
});

// CR 122.1 — "target creature with a stun counter on it" (Floodpits
// Drowner): at least one counter of the named kind. Reads the live
// `CardInstanceState.counters`, the same map `EffectCardFilter.hasCounter`
// reads off a card in a zone.
const hasCounterDescriptor = defineFilter<{ type: string }>({
    lower: (req) => req.hasCounter,
    checks: {
        permanent: (card, value) =>
            (card.counters?.[value.type] ?? 0) >= 1
                ? null
                : `Target must have a ${value.type} counter on it`,
    },
});

// CR 202.3 — "with mana value less than or equal to the number of cards in
// its controller's graveyard" (Drown in the Loch). Per candidate: the bound is
// the graveyard of the CANDIDATE'S controller — a permanent's `controllerId`,
// a spell's caster (`castById`, the stack object's controller as
// `controllerFilter`'s spell branch reads it) — read live off `ctx.state`, so
// the CR 608.2b resolution re-check compares against the graveyard as it is
// then. Fails CLOSED on a controller (or graveyard) the state cannot show.
function controllerGraveyardSize(
    ctx: TargetFilterCtx,
    controllerId: string | undefined
): number | undefined {
    if (controllerId === undefined) return undefined;
    const players = ctx.state.players;
    for (let i = 0; i < players.length; i++) {
        if (players[i].id === controllerId) return players[i].graveyard?.length;
    }
    return undefined;
}

const MV_AT_MOST_CONTROLLER_GRAVEYARD_VIOLATION =
    "Target's mana value must be at most the number of cards in its controller's graveyard";

const mvAtMostControllerGraveyardSizeDescriptor = defineFilter<true>({
    lower: (req) => (req.mvAtMostControllerGraveyardSize ? true : undefined),
    checks: {
        permanent: (card, _value, ctx) => {
            const size = controllerGraveyardSize(ctx, card.controllerId);
            return size !== undefined && mvOfPermanent(card) <= size
                ? null
                : MV_AT_MOST_CONTROLLER_GRAVEYARD_VIOLATION;
        },
        spell: (item, _value, ctx) => {
            const size = controllerGraveyardSize(ctx, item.castById);
            return size !== undefined && mvOfStackItem(item) <= size
                ? null
                : MV_AT_MOST_CONTROLLER_GRAVEYARD_VIOLATION;
        },
    },
});

/** CR 302.6 / 400.7 (issue #1824) — "…the active player has controlled
 *  continuously since the beginning of the turn" (Norritt, Arcum's Whistle).
 *  Supplies only the CONTINUITY half; the "who controls it" half is
 *  `controllerFilter`'s job (pair with `controller: "active"`).
 *
 *  Delegates to `hasControlledSinceTurnStart` — the ONE engine authority for
 *  this window, already backing `PermanentFilter.controlledSinceTurnStart` —
 *  so a target filter and a choice filter can never answer the same question
 *  differently.
 *
 *  **Fails CLOSED on a state view with no `turn`.** The two facts the
 *  predicate reads (`GameState.turn`, `GameState.controlChangedThisTurn`)
 *  both cross the wire verbatim, but the CLIENT-side filter callers build a
 *  synthetic `GameState`-shaped view by hand and a caller that omits them
 *  would otherwise fail OPEN: `enteredOnTurn >= undefined` is `false`, so
 *  every permanent — including one that entered this very turn — would read
 *  as continuously controlled and the board would offer targets `selectTarget`
 *  rejects. That is precisely the offered-set/accepted-set divergence this
 *  registry exists to make impossible, so the missing-fact case is an explicit
 *  discriminator here rather than an implicit invariant on callers. */
const controlledSinceTurnStartDescriptor = defineFilter<boolean>({
    lower: (req) => req.controlledSinceTurnStart,
    checks: {
        permanent: (card, value, ctx) => {
            if (typeof ctx.state.turn !== "number") {
                return "Target's control continuity cannot be verified";
            }
            return hasControlledSinceTurnStart(ctx.state, card) === value
                ? null
                : value
                  ? "Must target a permanent controlled continuously since the beginning of the turn"
                  : "Must target a permanent not controlled continuously since the beginning of the turn";
        },
    },
});

// CR 303.4b — host-relation filter ("target Aura attached to a land" /
// "... attached to a creature you control"). Reads the CANDIDATE's own
// `attachedTo` id, resolves the host permanent, and checks the host's card
// types / controller — never the candidate's own. A candidate with no
// current attachment (unattached, or attached to a PLAYER rather than a
// permanent — CR 303.4c "enchant player") has no host permanent to satisfy
// the filter and fails CLOSED.
const attachedToFilterDescriptor = defineFilter<{
    types?: CardType[];
    controlledBy?: TargetRequirement["controller"];
}>({
    lower: (req) => {
        const f = req.attachedToFilter;
        if (!f) return undefined;
        return { types: shorthandArray(f.types), controlledBy: f.controlledBy };
    },
    checks: {
        permanent: (card, value, ctx) => {
            const hostId = card.attachedTo;
            const host = hostId ? findPermanent(ctx.state, hostId) : undefined;
            if (!host) return "Target must be attached to a permanent";
            if (
                value.types &&
                !value.types.some((t) => host.types.includes(t))
            ) {
                return `Target must be attached to ${value.types.join(" or ")}`;
            }
            if (
                value.controlledBy &&
                !matchesBattlefieldController(
                    host.controllerId,
                    ctx.chooserId,
                    ctx.activePlayerId,
                    value.controlledBy
                )
            ) {
                return value.controlledBy === "you"
                    ? "Target must be attached to a permanent you control"
                    : value.controlledBy === "opponent"
                      ? "Target must be attached to a permanent an opponent controls"
                      : "Target must be attached to a permanent the active player controls";
            }
            return null;
        },
    },
});

// CR 202.2 — color-exclude filter (Terror's "nonblack").
const excludeColorsDescriptor = defineFilter<Color[]>({
    lower: (req) => shorthandArray(req.excludeColors),
    checks: {
        permanent: (card, value) =>
            value.some((c) => hasColor(card, c))
                ? `Target must not be ${value.join(" or ")}`
                : null,
    },
});

// CR 205.3 — subtype-exclude filter (Nettling Imp's "non-Wall").
const excludeSubtypesDescriptor = defineFilter<string[]>({
    lower: (req) => shorthandArray(req.excludeSubtypes),
    checks: {
        permanent: (card, value) =>
            value.some((s) => card.subtypes.includes(s))
                ? `Target must not be ${value.join(" or ")}`
                : null,
        // CR 205.3 / 400.7 (issue #1950 review, BLOCKER 2) — the CARD-kind
        // twin of the `permanent` check above, for a graveyard-zone
        // "target nonartifact card"-style negative subtype requirement.
        card: (card, value) =>
            value.some((s) => card.subtypes.includes(s))
                ? `Target must not be ${value.join(" or ")}`
                : null,
    },
});

// CR 202.2 — positive color filter (Circle of Protection).
const colorFilterDescriptor = defineFilter<Color>({
    lower: (req) => req.colorFilter,
    checks: {
        permanent: (card, value) =>
            hasColor(card, value) ? null : `Target must be ${value}`,
        // CR 202.2 — a spell/ability on the stack also has colors (its cast
        // colors, or a copy's colorOverride — CR 707.10); the same predicate
        // applies. T2 (ADR 0068 / issue #1409).
        spell: (item, value) =>
            hasColor(item, value) ? null : `Target must be ${value}`,
    },
});

// CR 202.2 — OR-over-colors filter ("a black or red source").
const colorFilterAnyDescriptor = defineFilter<ReadonlyArray<Color>>({
    lower: (req) => shorthandArray(req.colorFilterAny),
    checks: {
        permanent: (card, value) =>
            value.some((c) => hasColor(card, c))
                ? null
                : `Target must be ${value.join(" or ")}`,
        // CR 202.2 — a spell/ability on the stack also has colors (its cast
        // colors, or a copy's colorOverride — CR 707.10); the same
        // OR-over-colors predicate applies. Fixup of T2 (ADR 0068 / issue
        // #1409): this `spell` check was dropped when the spell kind was
        // added, silently loosening Greater Realm of Preservation's "black
        // or red source" gate to accept a spell of any color.
        spell: (item, value) =>
            value.some((c) => hasColor(item, c))
                ? null
                : `Target must be ${value.join(" or ")}`,
        // CR 202.2 / 400.7 (issue #1950 review round 2, MAJOR 4) — the
        // CARD-kind twin: a graveyard-zone "target white or black creature
        // card" (Dreams of the Dead, `ice/blue.cards.ts`) needs the SAME
        // OR-over-colors gate a battlefield target already has. Before this,
        // `colorFilterAny` had no `card` check and no `CARD_FILTER_KEYS`
        // entry, so it was silently ignored for a graveyard requirement —
        // the same fail-open class BLOCKER 2 (subtypeFilter) closed.
        card: (card, value) =>
            value.some((c) => hasColor(card, c))
                ? null
                : `Target must be ${value.join(" or ")}`,
    },
});

// CR 105.2a-c — colour-COUNT filter ("target monocolored permanent"): how many
// of the five colours the object has, whatever its kind.
function colorCountViolation(
    object: CardInstanceState,
    value: { min?: number; max?: number }
): string | null {
    const count = colorCount(STATIC_EFFECT_CTX.getColors(object));
    if (value.min !== undefined && count < value.min)
        return `Target must have at least ${value.min} color(s)`;
    if (value.max !== undefined && count > value.max)
        return `Target must have at most ${value.max} color(s)`;
    return null;
}

const colorCountFilterDescriptor = defineFilter<{
    min?: number;
    max?: number;
}>({
    lower: (req) => req.colorCountFilter,
    checks: {
        permanent: colorCountViolation,
        spell: colorCountViolation,
        card: colorCountViolation,
    },
});

// CR 701.26 — tap-state filter ("target tapped/untapped ~").
const tappedFilterDescriptor = defineFilter<"tapped" | "untapped">({
    lower: (req) => req.tappedFilter,
    checks: {
        permanent: (card, value) => {
            if (value === "tapped" && !card.isTapped)
                return "Target must be tapped";
            if (value === "untapped" && card.isTapped)
                return "Target must be untapped";
            return null;
        },
    },
});

// CR 508.1 / 509.1 — combat-role filter ("target attacking/blocking ~").
// NOTE: unlike the other array-shorthand filters, `lower` intentionally does
// NOT normalize to an array — the `PendingTarget.combatRoleFilter` carry
// preserves the requirement's original scalar-or-array shape (matching the
// pre-refactor `pendingTargetFiltersFromRequirement`, which copied it through
// unchanged). Normalization to an array happens inside the `permanent` check
// instead, exactly where the original `intrinsicPermanentTargetViolation` did it.
const combatRoleFilterDescriptor = defineFilter<CombatRole | CombatRole[]>({
    lower: (req) =>
        shorthandArray(req.combatRoleFilter) === undefined
            ? undefined
            : req.combatRoleFilter,
    checks: {
        permanent: (card, value, ctx) => {
            const roles = shorthandArray(value)!;
            // CR 509.1h — "blocked" is the attacker's state in
            // `combat.blockedAttackerIds` (it outlives its blockers), read
            // off the projected combat so the client mirrors the server.
            const ok = roles.some(
                (r) =>
                    (r === "attacking" && card.isAttacking) ||
                    (r === "blocking" && card.isBlocking) ||
                    // CR 110.5 — the tap state printed inside the disjunction.
                    (r === "tapped" && card.isTapped) ||
                    (r === "blocked" &&
                        card.isAttacking &&
                        ctx.state.combat?.blockedAttackerIds?.includes(
                            card.id
                        ) === true)
            );
            return ok ? null : `Target must be ${roles.join(" or ")}`;
        },
    },
});

// CR 509.1g — combat-partner filter ("target creature blocking or blocked by
// {self}", Cromat). `value` is the partnered object's instance id, bound from
// the `combatPartnerOfSource` directive. The relationship is read live from
// `combatPartnerIds`, whose assignments outlive the object's leaving the
// battlefield under a tombstone id (`departedCombatants`, issue #6333) — the
// CR 608.2b last-known information of a source that is gone by resolution. Both sides' OWN combat flags gate it too: a creature removed
// from combat (CR 506.4 — e.g. one that regenerated) stops blocking or being
// blocked by anything, even where an assignment list still names it. The
// source's flags are read only while it is still on the battlefield.
const combatPartnerOfDescriptor = defineFilter<string>({
    lower: (req) => req.combatPartnerOf,
    checks: {
        permanent: (card, value, ctx) => {
            const source = findPermanent(ctx.state, value);
            const sourceInCombat =
                !source || source.isAttacking || source.isBlocking;
            // A source that has LEFT the battlefield keeps its combat slots
            // under a tombstone id (issue #6333, `retireDepartingCombatant`).
            const recordId = source
                ? value
                : (ctx.state.combat?.departedCombatants?.[value] ?? value);
            return sourceInCombat &&
                (card.isAttacking || card.isBlocking) &&
                combatPartnerIds(ctx.state, recordId).includes(card.id)
                ? null
                : "Target must be blocking or blocked by the source";
        },
    },
});

/** CR 702 — does `card` have keyword `kw`? A static keyword lives in
 *  `staticAbilities`; a TRIGGERED keyword (cumulative upkeep, CR 702.24) is
 *  a keyword-tagged entry of its effective triggered abilities — printed or
 *  granted, and gone under a layer-6 "loses all abilities" (issue #2108). */
function hasKeywordAbility(card: CardInstanceState, kw: string): boolean {
    return (
        // CR 702.11e — looking for hexproof finds "hexproof from [quality]".
        hasStaticKeyword(card.staticAbilities, kw) ||
        effectiveTriggeredAbilities(card).some((a) => a.keyword === kw)
    );
}

// CR 702 — positive keyword filter ("target creature with flying").
const requireAbilityDescriptor = defineFilter<string>({
    lower: (req) => req.requireAbility,
    checks: {
        permanent: (card, value) =>
            hasKeywordAbility(card, value) ? null : `Target must have ${value}`,
    },
});

// CR 702 — disjunctive keyword filter ("target creature with trample or
// haste"). OR semantics across the listed keywords; orthogonal to the
// single-keyword `requireAbility` (a requirement sets one or the other, and
// both are ANDed by the loop when a card sets both anyway).
const requireAbilityAnyDescriptor = defineFilter<ReadonlyArray<string>>({
    lower: (req) => shorthandArray(req.requireAbilityAny),
    checks: {
        permanent: (card, value) =>
            value.some((kw) => hasKeywordAbility(card, kw))
                ? null
                : `Target must have ${value.join(" or ")}`,
    },
});

// CR 702 — negative keyword filter ("target creature without flying").
const excludeAbilityDescriptor = defineFilter<string>({
    lower: (req) => req.excludeAbility,
    checks: {
        permanent: (card, value) =>
            hasKeywordAbility(card, value)
                ? `Target must not have ${value}`
                : null,
    },
});

// CR 601.2c — "other than ~" / reflexive self-exclude (Phelia, Sorceress
// Queen). Carries the source id resolved from `excludeSource` by the caller.
const excludeInstanceIdsDescriptor = defineFilter<ReadonlyArray<string>>({
    lower: (req) => shorthandArray(req.excludeInstanceIds),
    checks: {
        permanent: (card, value) =>
            value.includes(card.id) ? "Can't target that permanent" : null,
        // "Return another target creature card from your graveyard" printed on
        // the graveyard card itself (Bonebind Orator): the source is a card here.
        card: (card, value) =>
            value.includes(card.id) ? "Can't target that card" : null,
    },
});

// CR 613 layer 7c — effective power bounds.
const powerFilterDescriptor = defineFilter<{ min?: number; max?: number }>({
    // CR 702.134a — "power less than this creature's power" lowers onto the
    // inclusive `max` (power is an integer, CR 107.1), so every reader of the
    // bound (offered set, carried `PendingTarget`, client) needs no second rule.
    lower: (req, _chosenX, sourcePower) => {
        if (!req.powerBelowSource) return req.powerFilter;
        const below = (sourcePower ?? 0) - 1;
        const max = req.powerFilter?.max;
        return {
            ...req.powerFilter,
            max: max === undefined ? below : Math.min(max, below),
        };
    },
    checks: {
        permanent: (card, value, ctx) => {
            const power = getEffectivePower(ctx.state, card);
            if (value.min !== undefined && power < value.min)
                return `Target must have power ≥ ${value.min}`;
            if (value.max !== undefined && power > value.max)
                return `Target must have power ≤ ${value.max}`;
            return null;
        },
    },
});

// CR 613 layer 7c — effective toughness bounds.
const toughnessFilterDescriptor = defineFilter<{
    min?: number;
    max?: number;
}>({
    lower: (req) => req.toughnessFilter,
    checks: {
        permanent: (card, value, ctx) => {
            const toughness = getEffectiveToughness(ctx.state, card);
            if (value.min !== undefined && toughness < value.min)
                return `Target must have toughness ≥ ${value.min}`;
            if (value.max !== undefined && toughness > value.max)
                return `Target must have toughness ≤ ${value.max}`;
            return null;
        },
    },
});

// CR 208.1 / CR 613.4c — bound on effective power + effective toughness
// ("total power and toughness 5 or less", Cut Down, issue #1352). A negative
// power is summed as negative (CR 107.1b).
const totalPowerToughnessFilterDescriptor = defineFilter<{
    min?: number;
    max?: number;
}>({
    lower: (req) => req.totalPowerToughnessFilter,
    checks: {
        permanent: (card, value, ctx) => {
            const total =
                getEffectivePower(ctx.state, card) +
                getEffectiveToughness(ctx.state, card);
            if (value.min !== undefined && total < value.min)
                return `Target must have total power and toughness ≥ ${value.min}`;
            if (value.max !== undefined && total > value.max)
                return `Target must have total power and toughness ≤ ${value.max}`;
            return null;
        },
    },
});

// CR 208.1 / CR 613.4c — effective power OR effective toughness inside the
// bound: at most `max` ("power or toughness 1 or less", Warping Wail) or at
// least `min` ("power or toughness 4 or greater", Repel Calamity). One value
// inside is enough.
const powerOrToughnessFilterDescriptor = defineFilter<{
    min?: number;
    max?: number;
}>({
    lower: (req) => req.powerOrToughnessFilter,
    checks: {
        permanent: (card, value, ctx) => {
            const power = getEffectivePower(ctx.state, card);
            const toughness = getEffectiveToughness(ctx.state, card);
            if (
                value.max !== undefined &&
                power > value.max &&
                toughness > value.max
            )
                return `Target must have power or toughness ≤ ${value.max}`;
            if (
                value.min !== undefined &&
                power < value.min &&
                toughness < value.min
            )
                return `Target must have power or toughness ≥ ${value.min}`;
            return null;
        },
    },
});

// CR 601.2c (issue #1104) — cross-slot same-controller constraint spanning
// two-or-more announced target slots of ONE requirement ("choose two target
// creatures controlled by the same player", Barrin's Spite). Unlike every
// other descriptor in this file, its legality does NOT depend solely on
// `value` (the static per-requirement `sameController: true`) — it depends
// on a SIBLING pick, threaded in via `ctx.siblingControllerId`
// (`siblingControllerIdFor`, below). `undefined` sibling (the FIRST pick in
// the pair, or the sibling has since left the battlefield, CR 608.2b)
// imposes no constraint — a same-controller pair only becomes checkable
// once one half is chosen, exactly like every other "nothing to compare
// yet" default in this registry.
const sameControllerDescriptor = defineFilter<boolean>({
    lower: (req) => req.sameController,
    checks: {
        permanent: (card, value, ctx) => {
            if (!value) return null;
            if (ctx.siblingControllerId === undefined) return null;
            return card.controllerId === ctx.siblingControllerId
                ? null
                : "Must target a creature controlled by the same player as the other chosen target";
        },
        // CR 108.4a + CR 404.1 — a card in a graveyard has no controller; the
        // pile it sits in belongs to its OWNER. "Cards from a single
        // graveyard" is therefore the same cross-slot relation read on
        // `ownerId`: every pick shares the first pick's graveyard.
        card: (card, value, ctx) => {
            if (!value) return null;
            if (ctx.siblingControllerId === undefined) return null;
            return card.ownerId === ctx.siblingControllerId
                ? null
                : "Must target a card in the same graveyard as the other chosen targets";
        },
    },
});

// CR 601.2c (issue #14048) — "two target creatures controlled by different
// players" (Run Away Together): no two picks of the requirement share a live
// controller. Like `sameController` it reads the earlier picks off the ctx, so
// the first pick is unconstrained.
const differentControllersDescriptor = defineFilter<boolean>({
    lower: (req) => req.differentControllers,
    checks: {
        permanent: (card, value, ctx) =>
            value && ctx.pickedControllerIds?.includes(card.controllerId)
                ? "Must target a permanent controlled by a different player than the other chosen target"
                : null,
    },
});

// CR 601.2c + CR 404.1 (issue #2912) — cross-slot zone-owner constraint:
// "target artifact cards from target player's graveyard". The value is the
// player an EARLIER group announced, lowered into the requirement at the group
// hand-off (`zoneOwnerOfPriorPlayerTarget`, `game.ts`). A card in a graveyard
// belongs to its OWNER (CR 108.4a), so the check reads `ownerId`.
const zoneOwnerIdDescriptor = defineFilter<string>({
    lower: (req) => req.zoneOwnerId,
    checks: {
        card: (card, value) =>
            card.ownerId === value
                ? null
                : "Must target a card in the announced player's graveyard",
    },
});

// CR 601.2c + CR 110.2 (issue #11230) — cross-slot controller constraint:
// "target creature that player or that planeswalker's controller controls"
// (Searing Blaze). The value is the player an EARLIER group named, lowered
// into the requirement at the group hand-off (`controlledByPriorTarget`,
// `controlledByPriorTargetPlayer` in `gre/targetGroupWalk.ts`). Permanent kind
// only: the candidate's LIVE controller must be that player.
const controlledByPlayerIdDescriptor = defineFilter<string>({
    lower: (req) => req.controlledByPlayerId,
    checks: {
        permanent: (card, value) =>
            card.controllerId === value
                ? null
                : "Must target a permanent the announced player controls",
    },
});

// Issue #7209 — "that was put there from anywhere this turn": a look-back at
// the graveyard object itself, stamped by `noteGraveyardArrival` (CR 400.7).
// Card kind only: a battlefield candidate is no graveyard object.
// `"battlefield"` keeps only a stamp that names the battlefield as the origin
// ("that was put there from the battlefield this turn").
const putIntoGraveyardThisTurnDescriptor = defineFilter<true | "battlefield">({
    lower: (req) => req.putIntoGraveyardThisTurn,
    checks: {
        card: (card, value) => {
            if (value === "battlefield") {
                return card.putIntoGraveyardThisTurn === "battlefield"
                    ? null
                    : "Must target a card put into a graveyard from the battlefield this turn";
            }
            return card.putIntoGraveyardThisTurn
                ? null
                : "Must target a card put into a graveyard this turn";
        },
    },
});

/** Resolves the LIVE controllerId a `sameController`-constrained
 *  requirement's NEXT pick must match (CR 601.2c, issue #1104), from
 *  whatever has already been chosen under the SAME requirement. Undefined
 *  when `sameController` isn't set, nothing has been picked yet (the first
 *  pick in the pair is unconstrained), or the first picked permanent has
 *  since left the battlefield (CR 608.2b — no constraint to enforce against
 *  a departed sibling). Shared by `getLegalTargets` (the offered set) and
 *  `selectTarget` (the accepted set, `game.ts`) so the two can never diverge
 *  (ADR 0068 "lower once, check everywhere"). */
export function siblingControllerIdFor(
    state: GameState,
    sameController: boolean | undefined,
    selected: ReadonlyArray<{ type: string; id: string; playerId?: string }>
): string | undefined {
    if (!sameController) return undefined;
    // CR 404.1 — a graveyard pick pins the graveyard's owner (the `playerId`
    // a `graveyard-card` selection carries), not a battlefield controller.
    const pile = selected.find((t) => t.type === "graveyard-card");
    if (pile) {
        return (
            pile.playerId ??
            state.players.find((p) => p.graveyard.some((c) => c.id === pile.id))
                ?.id
        );
    }
    const sibling = selected.find((t) => t.type === "permanent");
    if (!sibling) return undefined;
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const player = playerList[i];
        const card = player.battlefield.find((c) => c.id === sibling.id);
        if (card) return card.controllerId;
    }
    return undefined;
}

/** The live controllers of the permanents already picked under a
 *  `differentControllers` requirement (CR 601.2c), the ones its next pick must
 *  avoid. Undefined for any other requirement; a picked permanent that has
 *  left the battlefield names nobody. Shared by the offered and the accepted
 *  set, like `siblingControllerIdFor`. */
export function pickedControllerIdsFor(
    state: Pick<GameState, "players">,
    differentControllers: boolean | undefined,
    selected: ReadonlyArray<{ type: string; id: string }>
): string[] | undefined {
    if (!differentControllers) return undefined;
    const found: string[] = [];
    for (let i = 0; i < selected.length; i++) {
        const pick = selected[i]!;
        if (pick.type !== "permanent") continue;
        const controller = findPermanent(
            state as GameState,
            pick.id
        )?.controllerId;
        if (controller !== undefined) found.push(controller);
    }
    return found;
}

/** CR 601.2c — how many of `legal`, one requirement's candidates, can be
 *  announced together: a cross-slot controller relation caps the group below
 *  the number of candidates (one per controller for `differentControllers`,
 *  the largest single controller's share for `sameController`). A spell or
 *  ability whose required count exceeds it has no legal announcement. */
export function targetsAnnounceableTogether(
    state: GameState,
    requirement: Pick<
        TargetRequirement,
        "sameController" | "differentControllers"
    >,
    legal: ReadonlyArray<{ type?: string; id: string; playerId?: string }>
): number {
    if (!requirement.sameController && !requirement.differentControllers)
        return legal.length;
    const perController = new Map<string, number>();
    for (let i = 0; i < legal.length; i++) {
        const t = legal[i]!;
        // CR 108.4a — a card in a graveyard is held by its owner.
        const holder =
            t.playerId ??
            findPermanent(state, t.id)?.controllerId ??
            state.players.find((p) => p.graveyard.some((c) => c.id === t.id))
                ?.id;
        if (holder === undefined) continue;
        perController.set(holder, (perController.get(holder) ?? 0) + 1);
    }
    return requirement.differentControllers
        ? perController.size
        : Math.max(0, ...perController.values());
}

/** CR 601.2c — every target chosen for a SINGLE instance of the word
 *  "target" must be a DISTINCT object/player, whether that instance names
 *  one target (`count: 1`) or several (`count: N` — Dust to Dust's "two
 *  target artifacts", Magma Burst's kicked "another target"). A
 *  `TargetRequirement` with `count > 1` models exactly ONE such instance, so
 *  its slots are pairwise distinct by rule, not by card-specific wording —
 *  there is no printed shape where re-picking the same object for a second
 *  slot of the SAME requirement is legal (a card that wants that would need
 *  a SECOND, independent `targetRequirement`/`kickedTargetRequirement`
 *  instance, which this predicate is never consulted across).
 *
 *  Single authority for the exclusion (ADR 0068 "lower once, check
 *  everywhere"): `getLegalTargets` (the offered set), `applyOneTargetSelection`
 *  (the accepted set, `game.ts`) and the bot's `legalActions.ts` enumerator
 *  all call this so the three can never drift — the Phelia bug class applied
 *  to target IDENTITY rather than a filter field. */
export function isAlreadySelectedTarget(
    candidate: { type: string; id: string },
    selected: ReadonlyArray<{ type: string; id: string }>
): boolean {
    return selected.some(
        (s) => s.type === candidate.type && s.id === candidate.id
    );
}

// CR 202.3 — mana-value filter, X-resolved at `lower` time.
const mvFilterDescriptor = defineFilter<{
    min?: number;
    max?: number;
    equals?: number;
}>({
    lower: (req, chosenX, sourcePower) =>
        resolveMvFilter(req.mvFilter, chosenX, sourcePower),
    checks: {
        permanent: (card, value) =>
            matchesMvFilter(value, mvOfPermanent(card))
                ? null
                : "Target does not match the required mana value",
        // CR 202.3 — Spell Blast ("counter target spell with mana value X").
        // T2 (ADR 0068 / issue #1409): a stack item's mv is X-inclusive
        // (CR 202.3b), unlike a permanent's (X-cost permanents report 0).
        spell: (item, value) =>
            matchesMvFilter(value, mvOfStackItem(item))
                ? null
                : "Target does not match the required mana value",
        // CR 202.3 — Sevinne's Reclamation's "mana value 3 or less" applies
        // to graveyard-card targets too. T3 (ADR 0068 / issue #1410): reads
        // the instance-override-aware mana cost (`mvOfCard`), the exact
        // computation the pre-T3 graveyard branch used.
        card: (card, value) =>
            matchesMvFilter(value, mvOfCard(card))
                ? null
                : "Target does not match the required mana value",
    },
});

// CR 506.2 — "target player who attacked this turn" (Fire and Brimstone): the
// player must control a creature flagged as having attacked this turn.
const playerAttackedThisTurnDescriptor = defineFilter<boolean>({
    lower: (req) => (req.playerAttackedThisTurn ? true : undefined),
    checks: {
        player: (player) =>
            player.battlefield.some((c) => c.hasAttackedThisTurn)
                ? null
                : "Target player did not attack this turn",
    },
});

// CR 601.2c (issue #2707) — "target player who controls more creatures than
// they do and is their opponent" (Oath of Druids), and the same clause at
// `type: "Land"` (Oath of Lieges). Counts LIVE battlefield types on both
// sides — the layer-4 output (CR 613.1d), so an animated land counts as a
// creature — and compares
// STRICTLY, which is also what makes the "is their opponent" half free: no
// player controls more permanents than themselves, so the baseline seat can
// never satisfy its own comparison.
//
// Fails CLOSED — a baseline player the ctx cannot name (`than: "you"` with no
// `chooserId`, or a baseline absent from `state.players`) excludes every
// candidate rather than admitting all of them, so a caller that forgets to
// thread the seat ids narrows the offered set instead of widening the
// accepted one (the Phelia bug class runs the other way, ADR 0068).
const playerControlsMoreThanDescriptor = defineFilter<
    NonNullable<TargetRequirement["playerControlsMoreThan"]>
>({
    lower: (req) => req.playerControlsMoreThan,
    checks: {
        player: (player, value, ctx) => {
            const baselineId =
                value.than === "active" ? ctx.activePlayerId : ctx.chooserId;
            const baseline = baselineId
                ? ctx.state.players?.find((p) => p.id === baselineId)
                : undefined;
            if (!baseline) {
                return "Cannot compare permanent counts: baseline player unknown";
            }
            // `types` is REQUIRED on `CardInstanceState` and `slimCard`
            // preserves it verbatim, but the client reaches this check through
            // an `as unknown as PlayerState` cast off a projection whose own
            // `CardInstance` type declares it optional — so the cast, not the
            // type, is what guarantees it. Optional-chained rather than
            // trusted: a row that somehow arrives without `types` counts as
            // no match, which keeps the descriptor's fail-CLOSED promise
            // instead of throwing inside a React render.
            const count = (p: { battlefield: readonly CardInstanceState[] }) =>
                p.battlefield.filter(
                    (c) => c.types?.includes(value.type) ?? false
                ).length;
            return count(player) > count(baseline)
                ? null
                : `Target player does not control more ${value.type.toLowerCase()}s than the ${
                      value.than === "active" ? "active player" : "chooser"
                  }`;
        },
    },
});

// ─── T2 spell-only filter descriptors (ADR 0068 / issue #1409) ─────────────
// One entry per filter previously validated inline, independently, by BOTH
// `getLegalTargets`'s spell loop AND `selectTarget`'s spell branch (game.ts)
// — the spell-flavored half of the Phelia bug class. `controller` /
// `colorFilter` / `colorFilterAny` / `mvFilter` above already grew a `spell`
// check (they're cross-kind); these are the remaining filters that only ever
// apply to `type: "spell"` targets.

// CR 113 / 114.1 — stack-object KIND filter ("target ability", Ward's
// "spell or ability" — CR 702.21a). The omitted default means SPELLS ONLY
// (CR 701.6a: a "target spell" never targets an ability), so `lower`
// resolves the omitted case to its explicit default `"spell"` — the filter
// stays ALWAYS ACTIVE (never `undefined`, never skipped by the registry's
// loop semantics), matching the pre-refactor implicit default exactly.
const spellStackKindDescriptor = defineFilter<
    | "spell"
    | "activated-ability"
    | "ability"
    | "spell-or-triggered-ability"
    | "triggered-ability"
    | "any"
>({
    lower: (req) => req.spellStackKind ?? "spell",
    checks: {
        spell: (item, value) => {
            const isAbilityItem = !isSpellStackItem(item);
            const acceptsSpell =
                value === "spell" ||
                value === "spell-or-triggered-ability" ||
                value === "any";
            const acceptsAbility =
                value === "activated-ability" ||
                value === "ability" ||
                value === "spell-or-triggered-ability" ||
                value === "triggered-ability" ||
                value === "any";
            if (isAbilityItem) {
                if (!acceptsAbility) return "Target must be a spell";
                if (value === "spell-or-triggered-ability" && item.abilityId) {
                    return "Target must be a spell or triggered ability";
                }
                // CR 113.3b / 113.3c — an activated ability is no triggered ability.
                if (value === "triggered-ability" && item.abilityId) {
                    return "Target must be a triggered ability";
                }
                if (value === "activated-ability" && !item.abilityId) {
                    return "Target must be an activated ability";
                }
                return null;
            }
            return acceptsSpell ? null : "Target must be an ability";
        },
    },
});

// CR 113.7a — Brown Ouphe's "from an artifact source": the stack item's
// SOURCE card types must include at least one of these.
const stackSourceTypeFilterDescriptor = defineFilter<CardType[]>({
    lower: (req) => shorthandArray(req.stackSourceTypeFilter),
    checks: {
        spell: (item, value) =>
            value.some((t) => item.types.includes(t))
                ? null
                : "Target's source is not of the required type",
    },
});

// CR 114.1 — Mistfolk's "targets this creature" / Ward's reflexive self-pin
// (`spellTargetsSelfSource`, resolved to this by `raiseTriggerTargetSelection`
// before the requirement reaches here): the object must target one of the
// given permanent instance ids. Kind eligibility (spell vs ability) is
// already governed by `spellStackKind` above, so this filter no longer
// excludes abilities itself (Ward's "any" kind + this filter must admit
// both) — matches `getLegalTargets`'s pre-T2 behavior.
const spellTargetsInstanceIdsDescriptor = defineFilter<ReadonlyArray<string>>({
    lower: (req) => shorthandArray(req.spellTargetsInstanceIds),
    checks: {
        spell: (item, value) => {
            const tgts = item.targets ?? [];
            return tgts.some(
                (t) => t.type === "permanent" && value.includes(t.id)
            )
                ? null
                : "Target spell does not target the required permanent";
        },
    },
});

// CR 114.1 — Fork's "target instant or sorcery spell": an ability on the
// stack is never a spell, and an actual spell must match one of the given
// card types.
//
// Narrows the SPELL half of a stack-object target only, like `spellColorless`:
// an ability passes, because `spellStackKind` (always active, defaulting to
// spells only) has already decided whether abilities are admitted. So "instant
// spell, sorcery spell, or triggered ability" is this filter beside
// `spellStackKind: "spell-or-triggered-ability"`.
const spellTypeFilterDescriptor = defineFilter<CardType[]>({
    lower: (req) => shorthandArray(req.spellTypeFilter),
    checks: {
        spell: (item, value) =>
            !isSpellStackItem(item) || value.some((t) => item.types.includes(t))
                ? null
                : "Target is not a spell of the required type",
    },
});

// CR 114.1 — Spell Pierce's "target noncreature spell". Reuses the shared
// predicate (issue #683).
const spellExcludeTypeFilterDescriptor = defineFilter<CardType[]>({
    lower: (req) => shorthandArray(req.spellExcludeTypeFilter),
    checks: {
        spell: (item, value) =>
            spellMatchesExcludeTypeFilter(item, value)
                ? null
                : "Target is not a spell of the required type",
    },
});

// CR 114.1 + 208.2 — Stern Scolding's "target creature spell with power or
// toughness N or less". Reuses the shared predicate (issue #683).
const spellCreaturePtFilterDescriptor = defineFilter<{
    maxPowerOrToughness: number;
}>({
    lower: (req) => req.spellCreaturePtFilter,
    checks: {
        spell: (item, value) =>
            spellMatchesCreaturePtFilter(item, value)
                ? null
                : "Target is not a spell of the required type",
    },
});

// CR 115.7 / 115.10 — Reflecting Mirror: the chosen spell must have EXACTLY
// ONE target, and that target must be the activating player (the chooser).
const spellSingleTargetingControllerDescriptor = defineFilter<boolean>({
    lower: (req) => (req.spellSingleTargetingController ? true : undefined),
    checks: {
        spell: (item, _value, ctx) => {
            const isAbility = !isSpellStackItem(item);
            const tgts = item.targets ?? [];
            const ok =
                !isAbility &&
                tgts.length === 1 &&
                tgts[0].type === "player" &&
                tgts[0].id === ctx.chooserId;
            return ok
                ? null
                : "Target spell must have a single target that is you";
        },
    },
});

// CR 115.7 — "target spell with a single target": the chosen spell must have
// EXACTLY ONE target, of any kind. An ability never qualifies (the printed
// phrase says "spell"), exactly as in the controller-pinned sibling above.
const spellSingleTargetDescriptor = defineFilter<boolean>({
    lower: (req) => (req.spellSingleTarget ? true : undefined),
    checks: {
        spell: (item) =>
            isSpellStackItem(item) && (item.targets ?? []).length === 1
                ? null
                : "Target must be a spell with a single target",
    },
});

// CR 115.2 / 109.2 — a SPELL-PROPERTY filter (issue #1956, generalized to a
// conjunction by issue #2708): the chosen stack object must itself target at
// least one permanent matching EVERY clause AT ONCE — "Counter target spell
// that targets a creature" (Confound), "counter target spell or ability an
// opponent controls that targets a land you control" (Teferi's Response).
//
// The conjunction is the reason `types` and `controller` are ONE key rather
// than two: `checkSpellTargetFilters` runs each registered key independently,
// so two keys would ask "targets a land?" and "targets something you control?"
// of the candidate SEPARATELY and admit a spell targeting your creature and an
// opponent's land — fail-OPEN. One key, one witness, all clauses.
//
// Reads the candidate's OWN chosen targets, resolving each `"permanent"`
// selection against the live battlefield — "a creature" is a creature
// PERMANENT (CR 109.2), so a `"player"` / `"spell"` / graveyard-`"card"`
// selection never counts, and a permanent target that has already left the
// battlefield stops counting the moment it does (which is what makes
// Confound's own target go illegal, CR 608.2b). The `controller` clause reads
// the witness's LIVE `controllerId` through the same
// `matchesBattlefieldController` predicate every other controller filter uses
// (CR 109.4), relative to the CHOOSER — never to the candidate's own
// controller, which the top-level `controller` filter constrains separately.
// Fail-CLOSED: an untargeted spell has no targets and never qualifies.
const spellTargetsPermanentFilterDescriptor = defineFilter<{
    types?: CardType[];
    controller?: TargetRequirement["controller"];
}>({
    lower: (req) => {
        const f = req.spellTargetsPermanentFilter;
        // Only an ABSENT field drops the key. An empty object does NOT: the
        // filter's floor is "targets at least one permanent", so `{}` still
        // demands a witness and rejects an untargeted candidate. Returning
        // `undefined` here would delete the key from the forward set and admit
        // everything — the fail-OPEN this filter's whole shape exists to
        // avoid (review of PR #3279).
        if (!f) return undefined;
        const types = shorthandArray(f.types);
        return {
            ...(types === undefined ? {} : { types }),
            ...(f.controller === undefined ? {} : { controller: f.controller }),
        };
    },
    checks: {
        spell: (item, value, ctx) => {
            const tList = item.targets ?? [];
            for (let i = 0; i < tList.length; i++) {
                const t = tList[i];
                if (t.type !== "permanent") continue;
                const pList = ctx.state.players;
                for (let j = 0; j < pList.length; j++) {
                    const p = pList[j];
                    const perm = p.battlefield.find((c) => c.id === t.id);
                    if (!perm) continue;
                    if (
                        value.types &&
                        !value.types.some((ty) => perm.types.includes(ty))
                    ) {
                        continue;
                    }
                    if (
                        value.controller !== undefined &&
                        !matchesBattlefieldController(
                            perm.controllerId,
                            ctx.chooserId,
                            ctx.activePlayerId,
                            value.controller
                        )
                    ) {
                        continue;
                    }
                    return null;
                }
            }
            return `Target spell does not target ${describeTargetedPermanentClause(value)}`;
        },
    },
});

/** The human-readable tail of the `spellTargetsPermanentFilter` violation
 *  message ("a land you control", "a creature"). Kept beside the descriptor
 *  because the message is part of the filter's contract — `selectTarget`
 *  returns it verbatim to the client. */
function describeTargetedPermanentClause(value: {
    types?: CardType[];
    controller?: TargetRequirement["controller"];
}): string {
    const types = value.types?.length
        ? value.types.join(" or ").toLowerCase()
        : "a permanent";
    switch (value.controller) {
        case "you":
            return `${types} you control`;
        case "opponent":
            return `${types} an opponent controls`;
        case "active":
            return `${types} the active player controls`;
        default:
            return types;
    }
}

// CR 702.33a — a SPELL-PROPERTY filter (issue #1956): the chosen spell's own
// Kicker state ("Counter target spell if it was kicked"). Read through the
// per-Kicker payment record `totalKickerCount` derives from (ADR 0079), so a
// card with two independently payable Kickers qualifies when EITHER was paid —
// never off a separately-stored total that could drift from the record. An
// ability on the stack carries no `kickerPayments`, so it reads unkicked.
const spellWasKickedDescriptor = defineFilter<boolean>({
    lower: (req) => req.spellWasKicked,
    checks: {
        spell: (item, value) =>
            totalKickerCount(item.kickerPayments) > 0 === value
                ? null
                : value
                  ? "Target spell was not kicked"
                  : "Target spell was kicked",
    },
});

// CR 105.2c — "colorless spell": narrows the SPELL half of a stack-object
// target only. An ability on the stack passes (the kind filter above already
// decided whether abilities are admitted), so "triggered ability or colorless
// spell" is `spellStackKind: "spell-or-triggered-ability"` + this.
const spellColorlessDescriptor = defineFilter<boolean>({
    lower: (req) => (req.spellColorless ? true : undefined),
    checks: {
        spell: (item) =>
            !isSpellStackItem(item) ||
            STATIC_EFFECT_CTX.getColors(item).length === 0
                ? null
                : "Target spell must be colorless",
    },
});

// CR 114.1 + 701.8 — Equinox's granted counter ability: the chosen spell
// must be one that would destroy a land the activating player controls.
const spellWouldDestroyLandYouControlDescriptor = defineFilter<boolean>({
    lower: (req) => (req.spellWouldDestroyLandYouControl ? true : undefined),
    checks: {
        spell: (item, _value, ctx) =>
            ctx.chooserId !== undefined &&
            spellWouldDestroyLandControlledBy(ctx.state, item, ctx.chooserId)
                ? null
                : "Target spell would not destroy a land you control",
    },
});

/** The permanent-applicable filter keys T1 registers. `controller` is listed
 *  first so a controller violation surfaces before any intrinsic-filter
 *  violation, matching the prior hand-written check order at both call
 *  sites. NOT `keyof Omit<TargetRequirement, StructuralKey>` yet — that
 *  compile-time forcing function is T4's keystone (ADR 0068); this is an
 *  explicit list so T1 compiles standalone before every kind has coverage. */
export const PERMANENT_FILTER_KEYS = [
    "controller",
    "subtypeFilter",
    "typeOrSubtypeFilter",
    "supertypeFilter",
    "supertypeOrProducesFilter",
    "excludeSubtypes",
    "excludeSupertypes",
    "excludeTypes",
    "requireTypes",
    "excludeColors",
    "colorFilter",
    "colorFilterAny",
    "colorCountFilter",
    "tappedFilter",
    "combatRoleFilter",
    "combatPartnerOf",
    "requireAbility",
    "requireAbilityAny",
    "excludeAbility",
    "excludeInstanceIds",
    "powerFilter",
    "toughnessFilter",
    "totalPowerToughnessFilter",
    "powerOrToughnessFilter",
    "mvFilter",
    "sameController",
    "differentControllers",
    "controlledByPlayerId",
    "isToken",
    "dealtDamageThisTurn",
    "hasCounter",
    "mvAtMostControllerGraveyardSize",
    "controlledSinceTurnStart",
    "attachedToFilter",
    "owner",
] as const;

export type PermanentFilterKey = (typeof PERMANENT_FILTER_KEYS)[number];

/** The spell-ONLY filter keys T2 adds (issue #1409) — `controller` /
 *  `colorFilter` / `colorFilterAny` / `mvFilter` are cross-kind and already
 *  registered above by `PERMANENT_FILTER_KEYS`; these are exclusively
 *  `type: "spell"` filters. */
export const SPELL_ONLY_FILTER_KEYS = [
    "spellStackKind",
    "stackSourceTypeFilter",
    "spellTargetsInstanceIds",
    "spellTypeFilter",
    "spellExcludeTypeFilter",
    "spellCreaturePtFilter",
    "spellSingleTargetingController",
    "spellSingleTarget",
    "spellWouldDestroyLandYouControl",
    // Spell-PROPERTY filters (issue #1956) — the candidate's own chosen
    // targets / Kicker state rather than its characteristics.
    "spellTargetsPermanentFilter",
    "spellWasKicked",
    "spellColorless",
] as const;

export type SpellOnlyFilterKey = (typeof SPELL_ONLY_FILTER_KEYS)[number];

/** The player-ONLY filter key T3 adds (issue #1410) — `controller` is
 *  cross-kind and already registered above by `PERMANENT_FILTER_KEYS`; this
 *  is the sole filter exclusive to `type: "player"` targets. */
export const PLAYER_ONLY_FILTER_KEYS = [
    "playerAttackedThisTurn",
    "playerControlsMoreThan",
] as const;

export type PlayerOnlyFilterKey = (typeof PLAYER_ONLY_FILTER_KEYS)[number];

/** The registry — one `FilterDescriptor` per requirement-declared filter.
 *  Each descriptor above is authored with its own precise `V` via
 *  `defineFilter`; the aggregate map relaxes to `FilterDescriptor<unknown>`
 *  per value so a heterogeneous-by-key map can exist (`V` differs per
 *  filter: `Color`, `string[]`, `{ min?: number; max?: number }`, …).
 *
 *  **T4 keystone (ADR 0068, issue #1411):** `satisfies Record<FilterKey,
 *  FilterDescriptor<unknown>>` — NOT a type annotation (`: Record<...>`) —
 *  is the forcing function. `satisfies` checks the object literal against
 *  the target shape (every `FilterKey` must be present, no key may be
 *  missing) while still inferring the literal's own precise key type, unlike
 *  an annotation which would just widen to `Record<FilterKey, ...>` and
 *  silently accept a missing key as a type error attributed to the wrong
 *  line. Removing any entry below — or adding a new filter field to
 *  `TargetRequirement` without a matching entry — fails `tsc` right here. */
export const REGISTRY = {
    controller: controllerFilter as FilterDescriptor<unknown>,
    subtypeFilter: subtypeFilterDescriptor as FilterDescriptor<unknown>,
    typeOrSubtypeFilter:
        typeOrSubtypeFilterDescriptor as FilterDescriptor<unknown>,
    supertypeFilter: supertypeFilterDescriptor as FilterDescriptor<unknown>,
    supertypeOrProducesFilter:
        supertypeOrProducesFilterDescriptor as FilterDescriptor<unknown>,
    excludeSubtypes: excludeSubtypesDescriptor as FilterDescriptor<unknown>,
    excludeSupertypes: excludeSupertypesDescriptor as FilterDescriptor<unknown>,
    excludeTypes: excludeTypesDescriptor as FilterDescriptor<unknown>,
    requireTypes: requireTypesDescriptor as FilterDescriptor<unknown>,
    excludeColors: excludeColorsDescriptor as FilterDescriptor<unknown>,
    colorFilter: colorFilterDescriptor as FilterDescriptor<unknown>,
    colorFilterAny: colorFilterAnyDescriptor as FilterDescriptor<unknown>,
    colorCountFilter: colorCountFilterDescriptor as FilterDescriptor<unknown>,
    tappedFilter: tappedFilterDescriptor as FilterDescriptor<unknown>,
    combatRoleFilter: combatRoleFilterDescriptor as FilterDescriptor<unknown>,
    combatPartnerOf: combatPartnerOfDescriptor as FilterDescriptor<unknown>,
    requireAbility: requireAbilityDescriptor as FilterDescriptor<unknown>,
    requireAbilityAny: requireAbilityAnyDescriptor as FilterDescriptor<unknown>,
    excludeAbility: excludeAbilityDescriptor as FilterDescriptor<unknown>,
    excludeInstanceIds:
        excludeInstanceIdsDescriptor as FilterDescriptor<unknown>,
    powerFilter: powerFilterDescriptor as FilterDescriptor<unknown>,
    toughnessFilter: toughnessFilterDescriptor as FilterDescriptor<unknown>,
    totalPowerToughnessFilter:
        totalPowerToughnessFilterDescriptor as FilterDescriptor<unknown>,
    powerOrToughnessFilter:
        powerOrToughnessFilterDescriptor as FilterDescriptor<unknown>,
    mvFilter: mvFilterDescriptor as FilterDescriptor<unknown>,
    spellStackKind: spellStackKindDescriptor as FilterDescriptor<unknown>,
    stackSourceTypeFilter:
        stackSourceTypeFilterDescriptor as FilterDescriptor<unknown>,
    spellTargetsInstanceIds:
        spellTargetsInstanceIdsDescriptor as FilterDescriptor<unknown>,
    spellTypeFilter: spellTypeFilterDescriptor as FilterDescriptor<unknown>,
    spellExcludeTypeFilter:
        spellExcludeTypeFilterDescriptor as FilterDescriptor<unknown>,
    spellCreaturePtFilter:
        spellCreaturePtFilterDescriptor as FilterDescriptor<unknown>,
    spellSingleTargetingController:
        spellSingleTargetingControllerDescriptor as FilterDescriptor<unknown>,
    spellSingleTarget: spellSingleTargetDescriptor as FilterDescriptor<unknown>,
    spellWouldDestroyLandYouControl:
        spellWouldDestroyLandYouControlDescriptor as FilterDescriptor<unknown>,
    spellTargetsPermanentFilter:
        spellTargetsPermanentFilterDescriptor as FilterDescriptor<unknown>,
    spellWasKicked: spellWasKickedDescriptor as FilterDescriptor<unknown>,
    spellColorless: spellColorlessDescriptor as FilterDescriptor<unknown>,
    playerAttackedThisTurn:
        playerAttackedThisTurnDescriptor as FilterDescriptor<unknown>,
    playerControlsMoreThan:
        playerControlsMoreThanDescriptor as FilterDescriptor<unknown>,
    sameController: sameControllerDescriptor as FilterDescriptor<unknown>,
    differentControllers:
        differentControllersDescriptor as FilterDescriptor<unknown>,
    zoneOwnerId: zoneOwnerIdDescriptor as FilterDescriptor<unknown>,
    controlledByPlayerId:
        controlledByPlayerIdDescriptor as FilterDescriptor<unknown>,
    putIntoGraveyardThisTurn:
        putIntoGraveyardThisTurnDescriptor as FilterDescriptor<unknown>,
    isToken: isTokenDescriptor as FilterDescriptor<unknown>,
    dealtDamageThisTurn:
        dealtDamageThisTurnDescriptor as FilterDescriptor<unknown>,
    hasCounter: hasCounterDescriptor as FilterDescriptor<unknown>,
    mvAtMostControllerGraveyardSize:
        mvAtMostControllerGraveyardSizeDescriptor as FilterDescriptor<unknown>,
    controlledSinceTurnStart:
        controlledSinceTurnStartDescriptor as FilterDescriptor<unknown>,
    attachedToFilter: attachedToFilterDescriptor as FilterDescriptor<unknown>,
    owner: ownerDescriptor as FilterDescriptor<unknown>,
} satisfies Record<FilterKey, FilterDescriptor<unknown>>;

/** The requirement-derived filter VALUES for the permanent kind — the
 *  `lower()` output shape, and exactly what both `getLegalTargets` and
 *  `selectTarget` pass into `checkPermanentTargetFilters`. Structurally the
 *  same fields `intrinsicPermanentTargetViolation` used to take, plus
 *  `controller` (folded in by this slice). */
export type PermanentFilterValues = Partial<{
    controller: TargetRequirement["controller"];
    subtypeFilter: string[];
    typeOrSubtypeFilter: TypeOrSubtypeFilter;
    supertypeFilter: string[];
    supertypeOrProducesFilter: TargetRequirement["supertypeOrProducesFilter"];
    excludeSubtypes: string[];
    excludeSupertypes: string[];
    excludeTypes: CardType[];
    requireTypes: CardType[];
    excludeColors: Color[];
    colorFilter: Color;
    colorFilterAny: ReadonlyArray<Color>;
    colorCountFilter: { min?: number; max?: number };
    tappedFilter: "tapped" | "untapped";
    combatRoleFilter: CombatRole | CombatRole[];
    combatPartnerOf: string;
    requireAbility: string;
    requireAbilityAny: ReadonlyArray<string>;
    excludeAbility: string;
    excludeInstanceIds: ReadonlyArray<string>;
    powerFilter: { min?: number; max?: number };
    toughnessFilter: { min?: number; max?: number };
    totalPowerToughnessFilter: { min?: number; max?: number };
    powerOrToughnessFilter: { min?: number; max?: number };
    mvFilter: { min?: number; max?: number; equals?: number };
    sameController: boolean;
    differentControllers: boolean;
    controlledByPlayerId: string;
    isToken: boolean;
    dealtDamageThisTurn: true;
    hasCounter: { type: string };
    mvAtMostControllerGraveyardSize: true;
    controlledSinceTurnStart: boolean;
    attachedToFilter: {
        types?: CardType[];
        controlledBy?: TargetRequirement["controller"];
    };
    owner: "you";
}>;

/** Runs every SET filter in `values` against `candidate` through the
 *  registry's `permanent` check, in `PERMANENT_FILTER_KEYS` order. Returns
 *  the first violation message, or `null` when the candidate is legal. THE
 *  single authority both `getLegalTargets` (offered set) and `selectTarget`
 *  (accepted set, anti-spoof) call — the two can never diverge, since there
 *  is only one implementation to run. */
export function checkPermanentTargetFilters(
    ctx: TargetFilterCtx,
    candidate: CardInstanceState,
    values: PermanentFilterValues
): string | null {
    for (let i = 0; i < PERMANENT_FILTER_KEYS.length; i++) {
        const key = PERMANENT_FILTER_KEYS[i];
        const value = values[key];
        if (value === undefined) continue;
        const check = REGISTRY[key].checks.permanent;
        if (!check) {
            // Loop semantics (ADR 0068): a filter set but whose kind has no
            // check excludes the candidate. Unreachable in T1 — every
            // permanent-filter key above declares a `permanent` check — kept
            // for symmetry with the general registry contract.
            return "Target does not match the required filter";
        }
        const violation = check(candidate, value, ctx);
        if (violation) return violation;
    }
    return null;
}

/** Runs every permanent filter's `lower()` against `req`/`chosenX` and
 *  returns the subset with a defined value — the carry step
 *  (`pendingTargetFiltersFromRequirement`'s permanent-filter half). Each
 *  key's output IS the corresponding `PendingTarget` field, by construction. */
export function lowerPermanentFilters(
    req: TargetRequirement,
    chosenX: number | undefined,
    sourcePower?: number
): PermanentFilterValues {
    const out: Record<string, unknown> = {};
    for (let i = 0; i < PERMANENT_FILTER_KEYS.length; i++) {
        const key = PERMANENT_FILTER_KEYS[i];
        const value = REGISTRY[key].lower(req, chosenX, sourcePower);
        if (value !== undefined) out[key] = value;
    }
    return out as PermanentFilterValues;
}

/** Reads the PERMANENT-filter values back off a carrier that already holds the
 *  LOWERED values — i.e. a `PendingTarget`, whose filter fields ARE
 *  `lowerPermanentFilters`' output by construction. The permanent-kind twin of
 *  {@link spellFilterValuesFromCarrier} below, and for the same reason.
 *
 *  Exists so the two sites that USED to hand-write the forward list — the
 *  ACCEPTED set (`applyOneTargetSelection`, `game.ts`) and the client highlight
 *  (`matchesPermanentTargetFilters`, `src/lib/card-utils.ts`) — stop doing so.
 *  `PermanentFilterValues` is a `Partial<>`, so a missing line in a
 *  hand-written map is not a type error: the filter is carried onto the
 *  `PendingTarget`, the registry knows how to check it, and the one line that
 *  hands it over is simply absent — `selectTarget` then silently accepts a
 *  target `getLegalTargets` never offered, which is the offered≠accepted
 *  Phelia divergence (`78c0279c`) reopened one field at a time. Proven live,
 *  not hypothetical: deleting `controlledSinceTurnStart` from the `game.ts`
 *  map left `tsc` at exit 0 and 1000+ targeted tests green (issue #1824
 *  review). Iterating `PERMANENT_FILTER_KEYS` — the very list
 *  `checkPermanentTargetFilters` loops — makes the forwarded set and the
 *  checked set the SAME set by construction.
 *
 *  Typed tighter than its spell twin: `Pick<PendingTarget,
 *  PermanentFilterKey>` is the second half of the forcing function — a
 *  permanent-kind filter key that is not also a `PendingTarget` field fails
 *  `tsc` right here, since it could never survive the async gap between
 *  "targets requested" and "target submitted" (see
 *  `PENDING_TARGET_FILTER_KEYS`, `gre/state.ts`, the `satisfies`-shaped guard
 *  on the carry step itself). */
export function permanentFilterValuesFromCarrier(
    carrier: Pick<PendingTarget, PermanentFilterKey>
): PermanentFilterValues {
    const out: Record<string, unknown> = {};
    for (let i = 0; i < PERMANENT_FILTER_KEYS.length; i++) {
        const key = PERMANENT_FILTER_KEYS[i];
        const value = carrier[key];
        if (value !== undefined) out[key] = value;
    }
    // Re-asserted once rather than cast per field: `PendingTarget` widens a
    // couple of its persisted values (`colorFilter` is `string` there, `Color`
    // here) because the wire/DB shape can't carry the union.
    return out as PermanentFilterValues;
}

// ─── T2 spell-kind gate (ADR 0068 / issue #1409) ────────────────────────────

/** The full ordered set of filter keys a `type: "spell"` candidate is
 *  checked against — `controller` / `colorFilter` / `colorFilterAny` /
 *  `mvFilter` (cross-kind, registered by `PERMANENT_FILTER_KEYS`) PLUS every
 *  spell-only key. Order
 *  matches the pre-refactor `getLegalTargets` spell loop exactly (kind gate
 *  first, then controller, then the rest) so first-violation messages stay
 *  stable. NOT `keyof Omit<TargetRequirement, StructuralKey>` yet — T4's
 *  keystone (ADR 0068). */
export const SPELL_FILTER_KEYS = [
    "spellStackKind",
    "controller",
    "stackSourceTypeFilter",
    "spellTargetsInstanceIds",
    "colorFilter",
    "colorFilterAny",
    "colorCountFilter",
    "mvFilter",
    "mvAtMostControllerGraveyardSize",
    "spellTypeFilter",
    "spellExcludeTypeFilter",
    "spellCreaturePtFilter",
    "spellSingleTargetingController",
    "spellSingleTarget",
    "spellWouldDestroyLandYouControl",
    "spellTargetsPermanentFilter",
    "spellWasKicked",
    "spellColorless",
] as const;

export type SpellFilterKey = (typeof SPELL_FILTER_KEYS)[number];

/** The requirement-derived filter VALUES for the spell kind — the `lower()`
 *  output shape, and exactly what both `getLegalTargets` and `selectTarget`
 *  pass into `checkSpellTargetFilters`. */
export type SpellFilterValues = Partial<{
    spellStackKind:
        | "spell"
        | "activated-ability"
        | "ability"
        | "spell-or-triggered-ability"
        | "triggered-ability"
        | "any";
    controller: TargetRequirement["controller"];
    stackSourceTypeFilter: CardType[];
    spellTargetsInstanceIds: ReadonlyArray<string>;
    colorFilter: Color;
    colorFilterAny: ReadonlyArray<Color>;
    colorCountFilter: { min?: number; max?: number };
    mvFilter: { min?: number; max?: number; equals?: number };
    mvAtMostControllerGraveyardSize: true;
    spellTypeFilter: CardType[];
    spellExcludeTypeFilter: CardType[];
    spellCreaturePtFilter: { maxPowerOrToughness: number };
    spellSingleTargetingController: boolean;
    spellSingleTarget: boolean;
    spellWouldDestroyLandYouControl: boolean;
    spellTargetsPermanentFilter: {
        types?: CardType[];
        controller?: TargetRequirement["controller"];
    };
    spellWasKicked: boolean;
    spellColorless: boolean;
}>;

/** Runs every SET filter in `values` against `candidate` (a stack item)
 *  through the registry's `spell` check, in `SPELL_FILTER_KEYS` order.
 *  Returns the first violation message, or `null` when the candidate is
 *  legal. THE single authority both `getLegalTargets` (offered set) and
 *  `selectTarget` (accepted set, anti-spoof) call for `type: "spell"`
 *  targets — the two can never diverge (ADR 0068 / issue #1409, T2), closing
 *  the spell-flavored half of the Phelia bug class (stackSourceTypeFilter /
 *  spellTargetsInstanceIds / spellTypeFilter / spellExcludeTypeFilter /
 *  spellCreaturePtFilter / spellSingleTargetingController /
 *  spellWouldDestroyLandYouControl / spellStackKind were previously
 *  duplicated inline at both sites). */
export function checkSpellTargetFilters(
    ctx: TargetFilterCtx,
    candidate: StackItem,
    values: SpellFilterValues
): string | null {
    // CR 115.5 — never a legal target for itself, whatever the filters say.
    if (
        ctx.targetingStackItemId !== undefined &&
        candidate.id === ctx.targetingStackItemId
    ) {
        return "A spell or ability can't target itself";
    }
    for (let i = 0; i < SPELL_FILTER_KEYS.length; i++) {
        const key = SPELL_FILTER_KEYS[i];
        const value = values[key];
        if (value === undefined) continue;
        const check = REGISTRY[key].checks.spell;
        if (!check) {
            // Loop semantics (ADR 0068): a filter set but whose kind has no
            // check excludes the candidate. Unreachable — every key in
            // SPELL_FILTER_KEYS declares a `spell` check — kept for symmetry
            // with the general registry contract.
            return "Target does not match the required filter";
        }
        const violation = check(candidate, value, ctx);
        if (violation) return violation;
    }
    return null;
}

/** Reads the SPELL-filter values back off a carrier that already holds the
 *  LOWERED values — i.e. a `PendingTarget`, whose filter fields ARE
 *  `lowerSpellFilters`' output by construction.
 *
 *  Exists so the ACCEPTED-set site (`applyOneTargetSelection`, `game.ts`)
 *  stops hand-writing its forward list into `checkSpellTargetFilters`. A
 *  hand-written forward list is fail-OPEN for a future key — the filter is
 *  carried onto the `PendingTarget`, the check knows how to run it, and the
 *  one line that hands it over is missing, so `selectTarget` silently accepts
 *  a target `getLegalTargets` never offered. Iterating `SPELL_FILTER_KEYS` —
 *  the very list `checkSpellTargetFilters` loops — makes the forwarded set
 *  and the checked set the SAME set by construction. */
export function spellFilterValuesFromCarrier(
    carrier: Partial<Record<SpellFilterKey, unknown>>
): SpellFilterValues {
    const out: Record<string, unknown> = {};
    for (let i = 0; i < SPELL_FILTER_KEYS.length; i++) {
        const key = SPELL_FILTER_KEYS[i];
        const value = carrier[key];
        if (value !== undefined) out[key] = value;
    }
    return out as SpellFilterValues;
}

/** True when a `TargetRequirement` admits a STACK-OBJECT target (CR 114.1) —
 *  the gate every site uses before lowering/carrying/checking the spell-kind
 *  filters. Single authority for the `"spell" | "spell-or-permanent"` test
 *  that `pendingTargetFiltersFromRequirement` (`rules.ts`), the retarget
 *  producers and the CR 608.2b fizzle gate (`state.ts`) all need; the
 *  `type`-union widening rule (`gre-development.md` § Exhaustive target-type
 *  matching) then has ONE place to update instead of three inline copies. */
export function requirementAdmitsSpellTarget(req: TargetRequirement): boolean {
    const types = Array.isArray(req.type) ? req.type : [req.type];
    return types.includes("spell") || types.includes("spell-or-permanent");
}

/** The SPELL-ONLY half of `lowerSpellFilters` — the keys in
 *  `SPELL_ONLY_FILTER_KEYS`, excluding the cross-kind ones (`controller` /
 *  `colorFilter` / `colorFilterAny` / `mvFilter`).
 *
 *  Exists for the RETARGET producers (`requestCopyRetargetOn` and the
 *  resolution-time `retargetSpell` in `state.ts`, issue #1956), which build a
 *  `PendingTarget` by hand and already carry the cross-kind fields THEIR OWN
 *  way — `mvFilter` in particular is pre-resolved against the copied spell's
 *  announced X, so re-lowering it here with `chosenX: undefined` would
 *  silently clobber a resolved bound. Those producers used to hand-copy a
 *  hard-coded THREE of the spell-only filters and drop the rest, so a copy of
 *  a filtered counterspell could be retargeted at a spell the original could
 *  never have chosen — the fail-OPEN half of the Phelia bug class, one
 *  producer removed from the registry. Iterating the key list closes it for
 *  every spell-only filter at once, present and future: a filter added to
 *  `SPELL_ONLY_FILTER_KEYS` is carried by these producers automatically. */
export function lowerSpellOnlyFilters(
    req: TargetRequirement,
    chosenX: number | undefined
): SpellFilterValues {
    const out: Record<string, unknown> = {};
    for (let i = 0; i < SPELL_ONLY_FILTER_KEYS.length; i++) {
        const key = SPELL_ONLY_FILTER_KEYS[i];
        const value = REGISTRY[key].lower(req, chosenX);
        if (value !== undefined) out[key] = value;
    }
    return out as SpellFilterValues;
}

/** Runs every spell filter's `lower()` against `req`/`chosenX` and returns
 *  the subset with a defined value — the carry step
 *  (`pendingTargetFiltersFromRequirement`'s spell-filter half). Each key's
 *  output IS the corresponding `PendingTarget` field, by construction. Note
 *  `spellStackKind` is NEVER `undefined` in the output — its `lower()`
 *  resolves the omitted case to the explicit default `"spell"` so the filter
 *  stays always-active (see the descriptor's doc comment). */
export function lowerSpellFilters(
    req: TargetRequirement,
    chosenX: number | undefined,
    sourcePower?: number
): SpellFilterValues {
    const out: Record<string, unknown> = {};
    for (let i = 0; i < SPELL_FILTER_KEYS.length; i++) {
        const key = SPELL_FILTER_KEYS[i];
        const value = REGISTRY[key].lower(req, chosenX, sourcePower);
        if (value !== undefined) out[key] = value;
    }
    return out as SpellFilterValues;
}

// ─── T3 player-kind gate (ADR 0068 / issue #1410) ───────────────────────────

/** The full ordered set of filter keys a `type: "player"` candidate is
 *  checked against — `controller` (cross-kind, registered by
 *  `PERMANENT_FILTER_KEYS`) PLUS the player-only key. `controller` first so
 *  a controller violation surfaces before `playerAttackedThisTurn`, matching
 *  the pre-refactor `getLegalTargets`/`selectTarget` check order. NOT
 *  `keyof Omit<TargetRequirement, StructuralKey>` yet — T4's keystone
 *  (ADR 0068). */
export const PLAYER_FILTER_KEYS = [
    "controller",
    "playerAttackedThisTurn",
    "playerControlsMoreThan",
] as const;

export type PlayerFilterKey = (typeof PLAYER_FILTER_KEYS)[number];

/** The requirement-derived filter VALUES for the player kind — the
 *  `lower()` output shape, and exactly what both `getLegalTargets` and
 *  `selectTarget` pass into `checkPlayerTargetFilters`. */
export type PlayerFilterValues = Partial<{
    controller: TargetRequirement["controller"];
    playerAttackedThisTurn: boolean;
    playerControlsMoreThan: TargetRequirement["playerControlsMoreThan"];
}>;

/** Runs every SET filter in `values` against `candidate` (a player) through
 *  the registry's `player` check, in `PLAYER_FILTER_KEYS` order. Returns the
 *  first violation message, or `null` when the candidate is legal. THE
 *  single authority both `getLegalTargets` (offered set) and `selectTarget`
 *  (accepted set, anti-spoof) call for `type: "player"` targets — the two
 *  can never diverge (ADR 0068 / issue #1410, T3). Always-on gates
 *  (`playerHasShroud`) stay outside the registry (ADR 0068) — called
 *  separately at both sites, unchanged. */
export function checkPlayerTargetFilters(
    ctx: TargetFilterCtx,
    candidate: PlayerState,
    values: PlayerFilterValues
): string | null {
    for (let i = 0; i < PLAYER_FILTER_KEYS.length; i++) {
        const key = PLAYER_FILTER_KEYS[i];
        const value = values[key];
        if (value === undefined) continue;
        const check = REGISTRY[key].checks.player;
        if (!check) {
            // Loop semantics (ADR 0068): a filter set but whose kind has no
            // check excludes the candidate. Unreachable — every key in
            // PLAYER_FILTER_KEYS declares a `player` check — kept for
            // symmetry with the general registry contract.
            return "Target does not match the required filter";
        }
        const violation = check(candidate, value, ctx);
        if (violation) return violation;
    }
    return null;
}

/** Reads the PLAYER-filter values back off a carrier that already holds the
 *  LOWERED values — i.e. a `PendingTarget`, whose filter fields ARE
 *  `lowerPlayerFilters`' output by construction. The player-kind twin of
 *  {@link permanentFilterValuesFromCarrier} / {@link spellFilterValuesFromCarrier},
 *  and for the same reason: `PlayerFilterValues` is a `Partial<>`, so a
 *  hand-written `{ controller, playerAttackedThisTurn }` map literal at a
 *  forwarding site is complete today and fail-OPEN for the NEXT key — the
 *  filter is carried onto the `PendingTarget`, `checkPlayerTargetFilters`
 *  knows how to run it, and the one line that hands it over is simply absent,
 *  so the accepted set silently widens past the offered set (the Phelia bug
 *  class, ADR 0068). Iterating `PLAYER_FILTER_KEYS` — the very list
 *  `checkPlayerTargetFilters` loops — makes the forwarded set and the checked
 *  set the SAME set by construction.
 *
 *  Typed as tightly as its permanent twin: `Pick<PendingTarget,
 *  PlayerFilterKey>` is the second half of the forcing function — a
 *  player-kind filter key that is not also a `PendingTarget` field fails
 *  `tsc` right here, since it could never survive the async gap between
 *  "targets requested" and "target submitted". */
export function playerFilterValuesFromCarrier(
    carrier: Pick<PendingTarget, PlayerFilterKey>
): PlayerFilterValues {
    const out: Record<string, unknown> = {};
    for (let i = 0; i < PLAYER_FILTER_KEYS.length; i++) {
        const key = PLAYER_FILTER_KEYS[i];
        const value = carrier[key];
        if (value !== undefined) out[key] = value;
    }
    return out as PlayerFilterValues;
}

/** Runs every player filter's `lower()` against `req`/`chosenX` and returns
 *  the subset with a defined value — the carry step
 *  (`pendingTargetFiltersFromRequirement`'s player-filter half). Each key's
 *  output IS the corresponding `PendingTarget` field, by construction. */
export function lowerPlayerFilters(
    req: TargetRequirement,
    chosenX: number | undefined,
    sourcePower?: number
): PlayerFilterValues {
    const out: Record<string, unknown> = {};
    for (let i = 0; i < PLAYER_FILTER_KEYS.length; i++) {
        const key = PLAYER_FILTER_KEYS[i];
        const value = REGISTRY[key].lower(req, chosenX, sourcePower);
        if (value !== undefined) out[key] = value;
    }
    return out as PlayerFilterValues;
}

// ─── T3 card-kind gate (ADR 0068 / issue #1410) ─────────────────────────────
// "card" candidates are graveyard (and, if a future card ever needs it, hand)
// targets (CR 109.2 / 400.7 — Regrowth-style recursion). `controller`,
// `mvFilter` and `excludeTypes` are cross-kind (issue #1378), already
// registered by `PERMANENT_FILTER_KEYS`. `subtypeFilter` / `excludeSubtypes`
// (issue #1950 review, BLOCKER 2 — Lord of the Undead's "target Zombie card")
// and `colorFilterAny` (issue #1950 review round 2, MAJOR 4 — Dreams of the
// Dead's "target white or black creature card", `ice/blue.cards.ts`) close the
// same fail-open class: before each, a `zone: "graveyard"` requirement's
// filter was silently dropped by BOTH `getLegalTargets` and `selectTarget`
// (the offered set was wider than the Oracle text and the accepted set
// matched it, so nothing ever caught the drift). The POSITIVE CardType
// filter graveyard targets use is the requirement's own STRUCTURAL `type`
// field, not a registry filter — see the ADR's `StructuralKey` list;
// `excludeTypes` is its NEGATIVE counterpart and, unlike `type`, DOES route
// through the registry.

/** The full ordered set of filter keys a `type: "card"`-zone (graveyard)
 *  candidate is checked against. `controller` first, matching the
 *  pre-refactor check order (owner-relationship, then mana value);
 *  `excludeTypes` (issue #1378) next — a purely additive check order change,
 *  so every pre-existing violation message still wins over it;
 *  `subtypeFilter` / `excludeSubtypes` / `colorFilterAny` (issue #1950)
 *  appended last, for the same reason. NOT `keyof Omit<TargetRequirement,
 *  StructuralKey>` yet — T4's keystone (ADR 0068). A key missing here is a
 *  card-kind fail-open by construction (BLOCKER 2 / MAJOR 4) — before adding
 *  a new one, also update `CardFilterValues` and `pickCardFilterValues`
 *  below so both `selectTarget` (`game.ts`) and the client mirror
 *  (`matchesGraveyardTarget`, `src/lib/graveyard-targets.ts`) pick it up by
 *  construction rather than needing a second hand-edit each (MINOR 5). */
export const CARD_FILTER_KEYS = [
    "controller",
    "mvFilter",
    "excludeTypes",
    "subtypeFilter",
    "typeOrSubtypeFilter",
    "excludeSubtypes",
    "colorFilterAny",
    "colorCountFilter",
    "supertypeFilter",
    "excludeSupertypes",
    "sameController",
    "zoneOwnerId",
    "excludeInstanceIds",
    "putIntoGraveyardThisTurn",
] as const;

export type CardFilterKey = (typeof CARD_FILTER_KEYS)[number];

/** The requirement-derived filter VALUES for the card kind — the `lower()`
 *  output shape, and exactly what both `getLegalTargets` and `selectTarget`
 *  pass into `checkCardTargetFilters`. */
export type CardFilterValues = Partial<{
    controller: TargetRequirement["controller"];
    mvFilter: { min?: number; max?: number; equals?: number };
    excludeTypes: CardType[];
    subtypeFilter: string[];
    typeOrSubtypeFilter: TypeOrSubtypeFilter;
    excludeSubtypes: string[];
    colorFilterAny: ReadonlyArray<Color>;
    colorCountFilter: { min?: number; max?: number };
    supertypeFilter: string[];
    excludeSupertypes: string[];
    sameController: boolean;
    zoneOwnerId: string;
    excludeInstanceIds: ReadonlyArray<string>;
    putIntoGraveyardThisTurn: true | "battlefield";
}>;

/** Builds `CardFilterValues` directly off a `PendingTarget` (or the client's
 *  structurally-identical mirror of one), keyed by `CARD_FILTER_KEYS` — so a
 *  key registered there is picked up here AUTOMATICALLY, by construction
 *  (issue #1950 review round 2, MINOR 5). Both `selectTarget`'s
 *  graveyard-card branch (`convex/game.ts`) and the client mirror
 *  (`matchesGraveyardTarget`, `src/lib/graveyard-targets.ts`) call this
 *  INSTEAD OF hand-listing each field — a hand-maintained literal at either
 *  site is exactly the drift mechanism that let `subtypeFilter` (BLOCKER 2)
 *  and `colorFilterAny` (MAJOR 4) both go unenforced despite `PendingTarget`
 *  already carrying them. Mirrors `lowerCardFilters`'s own generic loop over
 *  `CARD_FILTER_KEYS`, just reading a already-lowered `PendingTarget`
 *  instead of a `TargetRequirement`. */
export function pickCardFilterValues(
    pt: Partial<Record<CardFilterKey, unknown>>
): CardFilterValues {
    const out: Record<string, unknown> = {};
    for (let i = 0; i < CARD_FILTER_KEYS.length; i++) {
        const key = CARD_FILTER_KEYS[i];
        const value = pt[key];
        if (value !== undefined) out[key] = value;
    }
    return out as CardFilterValues;
}

/** Runs every SET filter in `values` against `candidate` (a graveyard card)
 *  through the registry's `card` check, in `CARD_FILTER_KEYS` order. Returns
 *  the first violation message, or `null` when the candidate is legal. THE
 *  single authority both `getLegalTargets` (offered set) and `selectTarget`
 *  (accepted set, anti-spoof) call for graveyard-card targets — the two can
 *  never diverge (ADR 0068 / issue #1410, T3). This closes a real latent
 *  divergence: `selectTarget`'s pre-T3 graveyard-card branch never
 *  implemented `controller: "active"` at all, unlike `getLegalTargets` —
 *  now there is only one implementation to run at both sites. */
export function checkCardTargetFilters(
    ctx: TargetFilterCtx,
    candidate: CardInstanceState,
    values: CardFilterValues
): string | null {
    for (let i = 0; i < CARD_FILTER_KEYS.length; i++) {
        const key = CARD_FILTER_KEYS[i];
        const value = values[key];
        if (value === undefined) continue;
        const check = REGISTRY[key].checks.card;
        if (!check) {
            // Loop semantics (ADR 0068): a filter set but whose kind has no
            // check excludes the candidate. Unreachable — every key in
            // CARD_FILTER_KEYS declares a `card` check — kept for symmetry
            // with the general registry contract.
            return "Target does not match the required filter";
        }
        const violation = check(candidate, value, ctx);
        if (violation) return violation;
    }
    return null;
}

/** Runs every card filter's `lower()` against `req`/`chosenX` and returns the
 *  subset with a defined value — the carry step
 *  (`pendingTargetFiltersFromRequirement`'s card-filter half). Each key's
 *  output IS the corresponding `PendingTarget` field, by construction. */
export function lowerCardFilters(
    req: TargetRequirement,
    chosenX: number | undefined,
    sourcePower?: number
): CardFilterValues {
    const out: Record<string, unknown> = {};
    for (let i = 0; i < CARD_FILTER_KEYS.length; i++) {
        const key = CARD_FILTER_KEYS[i];
        const value = REGISTRY[key].lower(req, chosenX, sourcePower);
        if (value !== undefined) out[key] = value;
    }
    return out as CardFilterValues;
}
