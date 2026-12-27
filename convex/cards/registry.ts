import type {
    CardDefinition,
    ExpandedCardDefinition,
    ActivatedAbility,
    AiCombatHint,
    AiValueOverride,
    CardImageFace,
    ExpandedCardBackFace,
    CardSupertype,
    CardType,
    ChapterAbilityDefinition,
    Color,
    EffectOp,
    GameEventType,
    ManaCost,
    AsEntersChoice,
    StaticEffect,
    TargetRequirement,
    TokenSpec,
    TokenStaticEffectKey,
    TriggeredAbility,
} from "./types";
import { backFaceAsTokenSpec } from "./backFaceSpec";
import { resolveTokenStaticEffects } from "./tokenStaticEffects";
import {
    isTokenTriggeredEventKind,
    resolveTokenTriggeredAbilities,
} from "./tokenTriggeredAbilities";
// CR 114 (issue #1221) — side-effect import so the emblem registry
// (`convex/cards/emblems.ts`) is populated whenever the card catalogue loads.
import "./emblems";
import { expandAnnihilator } from "./abilities/annihilator";
import { expandDemonstrate } from "./abilities/demonstrate";
import { expandSuspend } from "./abilities/suspend";
import { expandIngest } from "./abilities/ingest";
import { expandUndaunted } from "./abilities/undaunted";
import { expandCascade } from "./abilities/cascade";
import { expandCipher } from "./abilities/cipher";
import { expandFirebending } from "./abilities/firebending";
import { expandChangeling } from "./abilities/changeling";
import { expandMobilize } from "./abilities/mobilize";
import { expandWard } from "./abilities/ward";
import { BESTOW_STATIC_EFFECT_KINDS, expandBestow } from "./abilities/bestow";
import { expandEchoCumulativeUpkeep } from "./abilities/echoCumulativeUpkeep";
import { expandFadingVanishing } from "./abilities/fadingVanishing";
import {
    expandImpending,
    IMPENDING_STATIC_EFFECT_KINDS,
    parseImpending,
} from "./abilities/impending";
import { expandHideaway } from "./abilities/hideaway";
import { expandKeywordTriggers } from "./abilities/keywordTriggers";
import { expandMentor } from "./abilities/mentor";
import { expandUnleash } from "./abilities/unleash";
import { expandModular } from "./abilities/modular";
import { expandSunburst } from "./abilities/sunburst";
import { expandRavenous } from "./abilities/ravenous";
import { expandEquipmentAttachTokens } from "./abilities/equipment";
import { expandRiot } from "./abilities/riot";
import { expandExtort } from "./abilities/extort";
import { expandChapterAbilities } from "./abilities/sagas";
import { expandClassLevelBars } from "./abilities/classLevels";
import { expandStationThresholds } from "./abilities/station";
import { expandCaseSections } from "./abilities/caseSections";
import { expandCompiledStatics } from "./compiledStatics";
import { expandShuffleFromAnywhere } from "./abilities/shuffleFromAnywhereReplacement";
import { expandControllerDamagePrevention } from "./abilities/controllerDamagePrevention";
import { expandDamageAsCounters } from "./abilities/damageAsCounters";
import { expandDamageLifeFloor } from "./abilities/damageLifeFloor";
import { expandCompiledReplacements } from "./compiledReplacements";
import { expandDamagePreventionCounterRemoval } from "./abilities/damagePreventionCounterRemoval";
import { expandCompiledTriggers } from "./compiledTriggers";
import { insetSpellTwinDefinition } from "./insetSpell";
import {
    isModalDoubleFaced,
    isTokenCodecBackFace,
    modalBackTwinDefinition,
} from "./modalDfc";
import { meldedManaValueCost, meldResultTwinDefinition } from "./meld";
import {
    lockStateDefinition,
    lockStateOfDefinitionId,
    SPLIT_HALF_SIDES,
    splitHalfTwinDefinition,
} from "./splitCard";
import { fusedSplitTwinDefinition } from "./fusedSplit";
import { parentIdOfTwin } from "./twinId";
import { hasDevoid } from "./colors";
import { setColorDefiningCostLookup } from "./manaCostLookup";
import { setCardSupertypeLookup } from "./supertypeLookup";

// ADR 0046 — Single registry seam. `getDefinition`/`tryGetDefinition` are the
// ONLY definition-resolution path for the engine, game mutations, projections,
// and the frontend (via `src/lib/card-utils.ts`'s public boundary). No
// consumer imports `convex/cards/sets/*` directly — enforced by the
// `no-restricted-imports` rule in `.oxlintrc.json` (CI-checked via
// `bun run lint`). Today this wraps the in-code `registry` Map, built once
// from the statically-imported set modules; later it can become a
// cache + DB read (ADR 0046) without any consumer noticing, because the
// return type never changes shape.
//
// Hydration on first request (issue #4856): the `registry` Map starts empty
// and a catalogue card enters it the first time it is looked up, from the lazy
// source `catalogue.ts` installs at load (the Definition Index locates it);
// the lookup stays synchronous, because the data is already in memory and
// only its registration is deferred. The client is no different (issue
// #4861): its compiled rows are decoded from the fetched packed corpus on
// first request, through the same lazy source.

/** What the registry accepts: a card as its file or its compiled row declares
 *  it, or a definition whose triggers are already rebuilt — a token's, a copy's,
 *  an expanded definition spread into a variant. `expandDefinition` takes
 *  either. */
export type RegistrableDefinition = CardDefinition | ExpandedCardDefinition;

/** Combined lookup: every `CardDefinition.id` resolves to its definition; a
 *  Print ID resolves to nothing (ADR 0140 §5). Filled on first request through
 *  the lazy source, or via `preloadDefinitions`. */
const registry = new Map<string, CardDefinition>();

/** Parent id → the ids of the derived faces `preloadDefinitions` registered
 *  with it, in registration order — so {@link registeredDefinitions} yields a
 *  card's twins right after the card, as the eager preload's insertion order
 *  did (issue #4856). */
const twinIdsByParent = new Map<string, readonly string[]>();

/** CR 113.6c (issue #2391) — the registry keys whose definition declares
 *  `offBattlefieldCharacteristics`. Exists purely so the hot readers in
 *  `gre/zoneCharacteristics.ts` can answer "does this card have a
 *  zone-conditional ability?" from a string `Set` instead of paying a
 *  `getDefinition` (map lookup + `expandDefinition` memo) per card — the
 *  state-based-action sweep asks it of EVERY card in every hidden zone of
 *  both players, on every SBA entry, and the answer is no for all but one
 *  card in the catalogue. Measured at 140 distinct hidden-zone cards, 20k
 *  `checkStateBasedActions` calls: the sweep adds 2.65µs/call resolving a
 *  definition per card, 0.73µs/call with this precheck.
 *
 *  DERIVED, never hand-maintained: `setRegistryEntry` below is the single
 *  write funnel for the map, so a card declaring the field is indexed by the
 *  same statement that registers it and the next such card cannot be missed.
 *  Grows monotonically — a later `set` on the same id that DROPS the field
 *  leaves a stale membership, which costs one wasted `tryGetDefinition` and
 *  changes no behaviour (`resolveZoneCharacteristics` re-reads the live
 *  definition and returns `null`). Fail-slow, never fail-open. */
const zoneConditionalIds = new Set<string>();

/** Ids whose definition declares a layer-2-to-5 static effect (PRD #2064 S4).
 *  Derived by `setRegistryEntry`; see `declaresLayer2to5StaticEffect`. */
const layer2to5StaticIds = new Set<string>();

/** Ids whose definition declares a layer-6 static effect (PRD #2064 S7).
 *  Derived by `setRegistryEntry`; see `declaresLayer6StaticEffect`. */
const layer6StaticIds = new Set<string>();

/** Ids whose definition declares a layer-7 static effect (PRD #2064 S7).
 *  Derived by `setRegistryEntry`; see `declaresLayer7StaticEffect`. */
const layer7StaticIds = new Set<string>();

/** Ids whose definition declares a `cast-permission` static (CR 601.3, issue
 *  #2706). Derived by `setRegistryEntry`; see `declaresCastPermission`. */
const castPermissionIds = new Set<string>();

/** Ids whose definition declares an attack / block / untap restriction
 *  static (issue #5154). Derived by `setRegistryEntry`; see
 *  `declaresCombatRestrictionStaticEffect`. */
const combatRestrictionStaticIds = new Set<string>();

/** Ids whose definition declares a static effect that LINGERS past its source
 *  (CR 611.3d, issue #3726). Derived by `setRegistryEntry`; see
 *  `declaresLingeringStaticEffect`. */
const lingeringStaticIds = new Set<string>();

/** Ids whose definition declares a static effect that functions from the
 *  GRAVEYARD (CR 113.6b). Derived by `setRegistryEntry`; see
 *  `declaresGraveyardStaticEffect`. */
const graveyardStaticIds = new Set<string>();

/** Ids whose definition declares a CR 612.6 full-text effect. Derived by
 *  `setRegistryEntry`; see `declaresFullTextEffect`. */
const fullTextIds = new Set<string>();

/** Ids whose definition declares `preventsLandPlayAndETB` (CR 614, the
 *  land-play lock). Derived by `setRegistryEntry`; see
 *  `declaresLandPlayLock`. */
const landPlayLockIds = new Set<string>();

/** Ids whose definition declares a GRAVEYARD-CAST GRANT a battlefield sweep
 *  reads: `graveyardPlayPermission` (ADR 0093), `grantsRetraceToOwnGraveyard`
 *  or `grantsEscapeToOwnGraveyard`. Derived by `setRegistryEntry`; see
 *  `declaresGraveyardCastGrant`. */
const graveyardCastGrantIds = new Set<string>();

/** The ONLY writer of `registry`. Keeps `zoneConditionalIds` in step. */
const setRegistryEntry = (key: string, def: CardDefinition): void => {
    registry.set(key, def);
    if (def.offBattlefieldCharacteristics) zoneConditionalIds.add(key);
    if (declaresStaticKind(def, LAYER_2_5_STATIC_KINDS)) {
        layer2to5StaticIds.add(key);
    }
    if (declaresStaticKind(def, LAYER_6_STATIC_KINDS)) layer6StaticIds.add(key);
    if (declaresStaticKind(def, LAYER_7_STATIC_KINDS)) layer7StaticIds.add(key);
    if (declaresStaticKind(def, COMBAT_RESTRICTION_STATIC_KINDS)) {
        combatRestrictionStaticIds.add(key);
    }
    if (declaresStaticKind(def, CAST_PERMISSION_STATIC_KINDS)) {
        castPermissionIds.add(key);
    }
    if (declaresLingeringStatic(def)) lingeringStaticIds.add(key);
    if (declaresGraveyardStatic(def)) graveyardStaticIds.add(key);
    if (def.fullText) fullTextIds.add(key);
    if (def.preventsLandPlayAndETB) landPlayLockIds.add(key);
    if (
        def.graveyardPlayPermission ||
        def.grantsRetraceToOwnGraveyard ||
        def.grantsEscapeToOwnGraveyard
    ) {
        graveyardCastGrantIds.add(key);
    }
};

/** CR 613.1b-e — the `StaticEffect` kinds the layers-2-to-5 derivation owns.
 *  Duplicated from `gre/layers2to5.ts`'s own table rather than imported: this
 *  module is the registry, and `gre/**` imports IT. The membership test below
 *  is one consumer; the other is layer 7's CR 613.6 test (`gre/layers.ts`),
 *  which cannot import `layers2to5.ts` without a cycle.
 *  `layer7Registry.test.ts` asserts the two agree. */
export const LAYER_2_5_STATIC_KINDS: ReadonlySet<string> = new Set<string>([
    "control-change",
    "type-add",
    "type-remove",
    "subtype-set",
    "subtype-add",
    "supertype-set",
    "color-grant",
    "color-set",
]);

/** Whether a definition declares a static effect of any kind in `kinds` —
 *  the ONE scan behind all three layer prechecks below.
 *
 *  FOUR places can hold one, and a precheck that reads fewer than four can
 *  answer a stale FALSE, which is the failure mode none of these prechecks is
 *  allowed to have (a source silently dropped from a derivation, with no test
 *  of its own to red):
 *
 *   - the definition's own `staticEffects[]`;
 *   - a MODE's (CR 700.2c — `getEffectiveStaticEffects` concatenates both);
 *   - `compiledStaticEffects[]`, the Oracle compiler's JSON-pure descriptors
 *     (issue #2700). These are rebuilt into real `staticEffects` at the
 *     `expandDefinition` seam, i.e. AFTER `setRegistryEntry` has indexed the
 *     RAW entry — so a compiled anthem's `staticEffects[]` does not exist yet
 *     at index time, and reading only that field made the whole layer-7 walk
 *     skip it (`oracle/__tests__/staticSlot.test.ts`). A descriptor's `kind`
 *     is the kind of the `StaticEffect` it rebuilds into, so it answers the
 *     question directly;
 *   - `bestow` (CR 702.103b, ADR 0084), whose layer-4 type change is injected
 *     by `expandBestow` at that same post-index seam;
 *   - an `"impending N"` keyword (CR 702.176a), whose layer-4 "not a
 *     creature" removal `expandImpending` injects at the same seam. */
const classSectionStatics = (
    def: CardDefinition
): readonly { readonly kind: string }[] =>
    (def.classLevelBars ?? []).flatMap((bar) => [
        ...(bar.staticEffects ?? []),
        ...(bar.compiledStaticEffects ?? []),
    ]);

/** CR 722.2a/b (issue #10528) — the kinds `expandStationThresholds` injects
 *  for a striation's P/T box and keywords, at the same post-index seam. */
const STATION_INJECTED_KINDS = ["type-add", "pt-set", "keyword-grant"] as const;

/** CR 722.2a — a station striation's printed statics, plus the kinds the
 *  expander will inject for its P/T box and keywords; none exist on the raw
 *  entry this index reads. */
const stationSectionDeclaresKind = (
    def: CardDefinition,
    kinds: ReadonlySet<string>
): boolean =>
    (def.stationThresholds ?? []).some(
        (t) =>
            [
                ...(t.staticEffects ?? []),
                ...(t.compiledStaticEffects ?? []),
            ].some((e) => kinds.has(e.kind)) ||
            ((t.creature !== undefined || (t.keywords ?? []).length > 0) &&
                STATION_INJECTED_KINDS.some((kind) => kinds.has(kind)))
    );

/** CR 702.169b — a Case's "Solved" statics, which reach `staticEffects` only at
 *  the `expandCaseSections` seam, after this index reads the raw entry. */
const caseSectionStatics = (
    def: CardDefinition
): readonly { readonly kind: string }[] => [
    ...(def.caseSections?.solved.staticEffects ?? []),
    ...(def.caseSections?.solved.compiledStaticEffects ?? []),
];

const declaresStaticKind = (
    def: CardDefinition,
    kinds: ReadonlySet<string>
): boolean =>
    (def.staticEffects ?? []).some((e) => kinds.has(e.kind)) ||
    (def.compiledStaticEffects ?? []).some((d) => kinds.has(d.kind)) ||
    // CR 717.2a — a Class section's statics reach `staticEffects` only at the
    // `expandClassLevelBars` seam, after this index reads the raw entry.
    classSectionStatics(def).some((e) => kinds.has(e.kind)) ||
    stationSectionDeclaresKind(def, kinds) ||
    caseSectionStatics(def).some((e) => kinds.has(e.kind)) ||
    (def.modes ?? []).some((m) =>
        (m.staticEffects ?? []).some((e) => kinds.has(e.kind))
    ) ||
    // CR 702.103b (ADR 0084) — bestow's layer-4 entries are injected by
    // `expandBestow` at the SAME seam `compiledStaticEffects` is rebuilt at,
    // so they do not exist on the raw entry this index reads either. The
    // `bestow` field is what says they will.
    (def.bestow !== undefined &&
        BESTOW_STATIC_EFFECT_KINDS.some((kind) => kinds.has(kind))) ||
    (parseImpending(def.staticAbilities) !== null &&
        IMPENDING_STATIC_EFFECT_KINDS.some((kind) => kinds.has(kind)));

/** CR 611.3d (issue #3726) — does any of `def`'s static effects declare
 *  `lingersAfterSourceLeaves`? The FIELD twin of `declaresStaticKind` above:
 *  the linger is orthogonal to the kind, so no set of kinds can answer it.
 *  Reads the same four places that function does, for the same reasons. */
const declaresLingeringStatic = (def: CardDefinition): boolean => {
    // `unknown` rather than the union: `lingersAfterSourceLeaves` is admitted
    // only on the characteristic-changing arm, so `tsc` rejects a predicate
    // typed to read it off every member — which is the type-level claim
    // holding, not a hole to widen.
    const lingers = (e: unknown): boolean =>
        (e as { lingersAfterSourceLeaves?: unknown })
            .lingersAfterSourceLeaves !== undefined;
    return (
        (def.staticEffects ?? []).some(lingers) ||
        (def.compiledStaticEffects ?? []).some(lingers) ||
        (def.modes ?? []).some((m) => (m.staticEffects ?? []).some(lingers))
    );
};

/** CR 113.6b — does any of `def`'s static effects declare it functions from
 *  the graveyard? The zone twin of `declaresLingeringStatic` above: the zone
 *  opt-in is orthogonal to the kind, and is admitted only on the
 *  characteristic-changing arm, hence the same `unknown` predicate. */
const declaresGraveyardStatic = (def: CardDefinition): boolean => {
    const fromGraveyard = (e: unknown): boolean =>
        (e as { zone?: unknown }).zone === "graveyard";
    return (
        (def.staticEffects ?? []).some(fromGraveyard) ||
        (def.compiledStaticEffects ?? []).some(fromGraveyard) ||
        (def.modes ?? []).some((m) =>
            (m.staticEffects ?? []).some(fromGraveyard)
        )
    );
};

/** CR 613.1f — the `StaticEffect` kinds the layer-6 derivation owns.
 *  Duplicated from `gre/layer6.ts`'s own table for the reason
 *  `LAYER_2_5_STATIC_KINDS` above is: this module is the registry, and
 *  `gre/**` imports IT. `layer6Registry.test.ts` asserts the two agree. */
const LAYER_6_STATIC_KINDS = new Set<string>([
    "keyword-grant",
    "keyword-remove",
    "ability-loss",
    "activated-grant",
    "triggered-grant",
]);

/** CR 613.4 — the `StaticEffect` kinds the layer-7 derivation owns.
 *  Duplicated from `gre/layers.ts`'s own table for the reason
 *  `LAYER_2_5_STATIC_KINDS` above is; `layers.test.ts` asserts the two agree. */
const LAYER_7_STATIC_KINDS = new Set<string>(["pt-buff", "pt-cda", "pt-set"]);

/** CR 601.3 — the one kind `gre/castPermissions.ts` scans for. */
const CAST_PERMISSION_STATIC_KINDS = new Set<string>(["cast-permission"]);

/** CR 508.1c / 509.1b / 502.3 (issue #5154) — the kinds the Brain's
 *  restriction pricing (`gre/ai/restrictionPricing.ts`) reads. */
const COMBAT_RESTRICTION_STATIC_KINDS = new Set<string>([
    "attack-restriction",
    "block-restriction",
    "global-attack-restriction",
    "untap-restriction",
]);

/** Membership in one of the three derived sets above, for an id that may never
 *  have been REGISTERED.
 *
 *  A registry miss is not the same answer as "declares nothing". A TOKEN has no
 *  printed card: its whole identity is the content-derived id
 *  `tokenDefinitionId` builds, and `tryGetDefinition` decodes it back into a
 *  definition on a MISS (`maybeSynthesizeToken`) and registers the result —
 *  which is what fills these sets. So the walk's own `tryGetDefinition` used to
 *  be the call that indexed a token, and a precheck standing AHEAD of it has to
 *  do that resolution itself, or its answer comes from the absence of a
 *  definition rather than from one.
 *
 *  Getting this wrong is not a wasted lookup, it is the stale FALSE these sets
 *  are documented not to have. Urza's Saga's Construct is printed 0/0 and its
 *  entire P/T is a `pt-cda` (`cards/tokenStaticEffects.ts`, whose own header
 *  records the last time this class of bug killed it): on any process whose
 *  registry was filled by `preloadDefinitions` alone — a browser client running
 *  the Brain, a cold isolate — the layer-7 walk would skip it forever and the
 *  CR 704.5f zero-toughness SBA would eat it.
 *
 *  Cheap on both hot paths: a registered id answers from a `Set` plus a `Map`,
 *  and an unregistered NON-token id is refused by `maybeSynthesizeToken`'s
 *  `startsWith("token:")` before anything is parsed. */
const declaresIndexedStatic = (
    cardId: string,
    indexed: ReadonlySet<string>
): boolean => {
    if (indexed.has(cardId)) return true;
    if (registry.has(cardId)) return false;
    // CR 709.5 — a lock-state id is synthesized on lookup and never
    // registered, so it is never indexed itself. Its fields are a subset of
    // its parent's (the unlocked halves' text, ADR 0123 §2), so the parent's
    // membership answers: a stale TRUE for a locked door, never a stale FALSE.
    const lockState = lockStateOfDefinitionId(cardId);
    if (lockState) return declaresIndexedStatic(lockState.parentId, indexed);
    tryGetDefinition(cardId);
    return indexed.has(cardId);
};

/** CR 611.3d (issue #3726) — does `cardId`'s definition declare a static effect
 *  that keeps applying after its source leaves the battlefield? The fifth of
 *  these prechecks, and it stands on the hottest path of the five:
 *  `removePermanentTo` is the single funnel for EVERY battlefield departure, so
 *  the ISMCTS search pays it on every rollout that kills, sacrifices or bounces
 *  anything — and a handful of cards in the whole catalogue declare a linger.
 *  Without it the funnel pays a `tryGetDefinition` (registry lookup +
 *  `maybeSynthesizeToken` + `expandDefinition`) and a `getEffectiveStaticEffects`
 *  call before it can learn there is nothing to snapshot.
 *
 *  Same derived-membership discipline and the same fail-slow trade as its four
 *  twins above: a stale TRUE costs one wasted lookup and never a wrong answer,
 *  because `snapshotLingeringStaticEffects` still reads the live definition
 *  before freezing anything; a stale FALSE is impossible, because every write
 *  goes through `setRegistryEntry`. */
export const declaresLingeringStaticEffect = (cardId: string): boolean =>
    declaresIndexedStatic(cardId, lingeringStaticIds);

/** CR 612.6 — does `cardId`'s definition declare a full-text effect? The
 *  precheck `syncFullTextEffects` (`gre/fullText.ts`) asks of every
 *  battlefield permanent at every layer recompute, so a board with no such
 *  card costs one `Set.has` per permanent. Same derived-membership discipline
 *  and fail-slow trade as its twins: a stale TRUE costs one lookup, a stale
 *  FALSE is impossible. */
export const declaresFullTextEffect = (cardId: string): boolean =>
    declaresIndexedStatic(cardId, fullTextIds);

/** CR 614 (the land-play lock, Worms of the Earth) — does `cardId`'s
 *  definition declare `preventsLandPlayAndETB`? The precheck
 *  `landPlayLockActive` (`gre/state.ts`) asks of every battlefield permanent
 *  at every state-based-action check and every land entry (issue #10097), so
 *  a board with no lock source costs one `Set.has` per permanent instead of a
 *  definition lookup. Same derived-membership discipline and fail-slow trade
 *  as its twins: a stale TRUE costs one lookup, a stale FALSE is impossible. */
export const declaresLandPlayLock = (cardId: string): boolean =>
    declaresIndexedStatic(cardId, landPlayLockIds);

/** Does `cardId`'s definition declare a graveyard-cast grant — a graveyard
 *  play permission (ADR 0093), or retrace or escape granted to its
 *  controller's graveyard? The precheck the three battlefield
 *  sweeps behind `graveyardCastMechanism` ask of every permanent
 *  (`getGraveyardPlayPermissions`, `collectRetraceGrants`, `getGrantedEscape`):
 *  each is asked once per graveyard card, by the move enumerator and twice by
 *  the leaf evaluation, so on a board of thirty permanents and two dozen
 *  graveyard cards they were most of the definition lookups a search made
 *  (issue #10755). All three fields are written on the raw entry — by a
 *  hand-written definition or by the compiler's lowering, never by an
 *  expander — so the raw entry `setRegistryEntry` indexes answers exactly.
 *  Same derived-membership discipline and fail-slow trade as its twins: a
 *  stale TRUE costs one lookup, a stale FALSE is impossible. */
export const declaresGraveyardCastGrant = (cardId: string): boolean =>
    declaresIndexedStatic(cardId, graveyardCastGrantIds);

/** CR 113.6c (issue #2391) — does `cardId`'s definition declare
 *  zone-conditional characteristics? A cheap precheck for the readers in
 *  `gre/zoneCharacteristics.ts`; see {@link zoneConditionalIds}. `false` for
 *  an unregistered id and for a synthesized token (neither can declare the
 *  field), so a `false` answer always means "nothing to resolve".
 *
 *  With a lazy definition source installed (issue #4165) an unregistered id
 *  may be a compiled row nobody has looked up yet, so it is resolved first —
 *  the same discipline as {@link declaresIndexedStatic}; without one the
 *  answer is the bare set, exactly as before. */
export const declaresOffBattlefieldCharacteristics = (
    cardId: string
): boolean =>
    // The lazy-source branch asks the same set first itself, so it is not
    // asked twice on the hidden-zone sweep (issue #10097).
    definitionSource !== null
        ? declaresIndexedStatic(cardId, zoneConditionalIds)
        : zoneConditionalIds.has(cardId);

/** CR 613.1b-e (PRD #2064 S4) — does `cardId`'s definition declare any
 *  layer-2-to-5 static effect? The precheck `gre/layers2to5.ts`'s board scan
 *  runs before it will touch the registry at all.
 *
 *  It exists because that scan is the hottest thing in the slice: it runs on
 *  every permanent at every sync, and every sync runs at every apply site,
 *  which the ISMCTS search pays on every node it expands. Measured: stubbing
 *  the scan out took a search-heavy test file from 327s to 250s. The
 *  overwhelming majority of permanents declare nothing here, and a `Set.has` on
 *  the id answers that without a registry lookup or an `expandDefinition`.
 *
 *  Same DERIVED-membership discipline as `zoneConditionalIds` above, including
 *  its trade: `withTemporaryDefinition` restoring a previous entry can leave a
 *  stale TRUE membership, which costs one wasted lookup and never a wrong
 *  answer — the scan still reads the live definition before deriving anything.
 *  A stale FALSE is impossible: every write goes through `setRegistryEntry`. */
export const declaresLayer2to5StaticEffect = (cardId: string): boolean =>
    declaresIndexedStatic(cardId, layer2to5StaticIds);

/** CR 613.1f (PRD #2064 S7) — does `cardId`'s definition declare any layer-6
 *  static effect? The exact twin of `declaresLayer2to5StaticEffect` above, one
 *  layer over, and it exists for the same measured reason: `gre/layer6.ts`'s
 *  board scan resolves a definition per battlefield source at every sync, every
 *  sync runs at every apply site, and the ISMCTS search pays that on every node
 *  it expands. Almost no permanent declares a layer-6 static effect, and a
 *  `Set.has` on the id says so without a registry lookup or an
 *  `expandDefinition`.
 *
 *  Same DERIVED-membership discipline and the same trade as its twin: a stale
 *  TRUE (a `withTemporaryDefinition` restore) costs one wasted lookup and never
 *  a wrong answer, because the scan still reads the live definition before
 *  deriving anything; a stale FALSE is impossible, because every write goes
 *  through `setRegistryEntry`. */
export const declaresLayer6StaticEffect = (cardId: string): boolean =>
    declaresIndexedStatic(cardId, layer6StaticIds);

/** CR 613.4 (PRD #2064 S7) — does `cardId`'s definition declare any layer-7
 *  static effect? The third of these prechecks, and the one with the widest
 *  reach: layer 7 has no board pass to hoist into, so `layer7EffectsFor` walks
 *  every battlefield source on EVERY P/T read (`getEffectivePower`,
 *  `getEffectiveToughness`), which the SBA loop and combat ask of every
 *  creature. Same derived-membership discipline and same fail-slow trade as its
 *  two twins above. */
export const declaresLayer7StaticEffect = (cardId: string): boolean =>
    declaresIndexedStatic(cardId, layer7StaticIds);

/** CR 113.6b — does `cardId`'s definition declare a static effect that
 *  functions from the graveyard? The precheck every layer's graveyard source
 *  walk (`graveyardStaticSources`, `gre/layers.ts`) asks of each graveyard
 *  card, so a graveyard full of cards that declare nothing there costs one
 *  `Set.has` per card. Same derived-membership discipline and same fail-slow
 *  trade as the three layer prechecks above. */
export const declaresGraveyardStaticEffect = (cardId: string): boolean =>
    declaresIndexedStatic(cardId, graveyardStaticIds);

/** CR 508.1c / 509.1b / 502.3 (issue #5154) — does `cardId`'s definition
 *  declare an attack, block, global-attack or untap restriction static? The
 *  precheck the Brain's restriction pricing (`gre/ai/restrictionPricing.ts`)
 *  asks of every battlefield permanent before walking a leaf: a board with no
 *  such source — nearly every board — then costs one `Set.has` per permanent
 *  instead of a per-creature walk of both battlefields. Same derived-
 *  membership discipline and the same fail-slow trade as its twins above. */
export const declaresCombatRestrictionStaticEffect = (
    cardId: string
): boolean => declaresIndexedStatic(cardId, combatRestrictionStaticIds);

/** CR 601.3 (issue #2706) — does `cardId`'s definition declare a
 *  `cast-permission` static? The fourth of these prechecks, and it earns its
 *  place on the same measured grounds: `collectCastPermissions`
 *  (`gre/castPermissions.ts`) walks EVERY permanent on BOTH battlefields, and
 *  the cast path asks it up to four times per hand card — the timing gate, the
 *  cast-option list, and the Bot's enumerator twice — which the ISMCTS search
 *  then pays at every node it expands. Almost no permanent grants a cast
 *  permission, and a `Set.has` on the id says so without a registry lookup or
 *  an `expandDefinition`.
 *
 *  Same derived-membership discipline and the same fail-slow trade as its three
 *  twins: a stale TRUE costs one wasted lookup and never a wrong answer,
 *  because the scan still reads the live definition before deriving anything;
 *  a stale FALSE is impossible, because every write goes through
 *  `setRegistryEntry`. */
export const declaresCastPermission = (cardId: string): boolean =>
    declaresIndexedStatic(cardId, castPermissionIds);

/** Preload a batch of CardDefinitions into the runtime registry. Idempotent:
 *  calling twice with the same id is a no-op (later loads win the value). */
export function preloadDefinitions(
    defs: readonly RegistrableDefinition[]
): void {
    for (let i = 0; i < defs.length; i++) {
        const def = defs[i];
        setRegistryEntry(def.id, def);
        const twinIds: string[] = [];
        // CR 716.2 / 723.2 (ADR 0120 §2) — THE seam where an inset spell's
        // TWIN definition enters the registry. Here, and not in
        // `setRegistryEntry`, for two reasons: this is the one BATCH funnel
        // every hydration path already goes through (the server catalogue's
        // `preloadDefinitions(allCards)`, the client's preload, and
        // compiled-row hydration), while `setRegistryEntry` also serves the
        // test-only `withTemporaryDefinition` swap, where a
        // twin registered under a temporary definition would outlive the swap
        // it came in with.
        //
        // The twin is registered under `${parent.id}#${kind}` and NOWHERE
        // else: it never reaches `catalogue.ts`'s `allCards`, which is built
        // from set-module exports, so deck legality, the Limited pool,
        // `check:index` and `getAllCardNames` cannot see it (CR 716.2c — one
        // card is one card).
        const twin = insetSpellTwinDefinition(def);
        if (twin) {
            setRegistryEntry(twin.id, twin);
            twinIds.push(twin.id);
        }
        // CR 709.3b (ADR 0121 §2) — the same seam for a SPLIT card's two
        // halves: "while on the stack, only the characteristics of the half
        // being cast exist", so each half is a real definition under
        // `${parent.id}#left` / `#right`, registered here and NOWHERE else.
        // CR 709.2 — one card is one card: `allCards` is built from set-module
        // exports, so deck legality, the Limited pool, `check:index` and
        // `getAllCardNames` keep seeing exactly one Wax // Wane.
        const sideList = SPLIT_HALF_SIDES;
        for (let j = 0; j < sideList.length; j++) {
            const side = sideList[j];
            const half = splitHalfTwinDefinition(def, side);
            if (half) {
                setRegistryEntry(half.id, half);
                twinIds.push(half.id);
            }
        }
        // CR 702.102 — a split card with fuse has a THIRD castable object,
        // the fused split spell, registered on the same terms as its halves.
        const fused = fusedSplitTwinDefinition(def);
        if (fused) {
            setRegistryEntry(fused.id, fused);
            twinIds.push(fused.id);
        }
        // CR 712.6e (ADR 0122 §1) — the same seam for a MODAL double-faced
        // card's back face: "while a modal double-faced permanent is on the
        // battlefield, it has only the characteristics of the face that's
        // up", so that face is a real definition under `${parent.id}#back`,
        // registered here and NOWHERE else. CR 712.6a — outside the
        // battlefield and the stack the card has only its FRONT face's
        // characteristics, which is the flat definition every enumerator
        // already holds, so `allCards` keeps seeing exactly one Sink into
        // Stupor and deck legality, the Limited pool, `check:index` and
        // `getAllCardNames` learn nothing new.
        const modalBack = modalBackTwinDefinition(def);
        if (modalBack) {
            setRegistryEntry(modalBack.id, modalBack);
            twinIds.push(modalBack.id);
        }
        // CR 713.1b / 713.5c (ADR 0161) — the same seam for a MELD card's
        // combined back face: it determines characteristics only as a
        // melded permanent, so it is a real definition under
        // `${parent.id}#meld`, registered here and NOWHERE else — the pair
        // stays two cards everywhere `allCards` reaches.
        const meldResult = meldResultTwinDefinition(def);
        if (meldResult) {
            setRegistryEntry(meldResult.id, meldResult);
            twinIds.push(meldResult.id);
        }
        if (twinIds.length > 0) twinIdsByParent.set(def.id, twinIds);
    }
}

/** TEST-ONLY seam. Serves `def` from the registry for the duration of `fn`,
 *  then restores whatever entry (if any) held that id before — the single,
 *  centralised implementation of "temporarily alter what `getDefinition`
 *  returns".
 *
 *  Exists because the node test projects run `isolate: false` (one module
 *  registry per worker) and the shared catalogue is DEEP-FROZEN in test
 *  setup (`vitest.setup.node.ts`): a test may not mutate a shared definition
 *  in place, not even with a `finally` restore — a dropped or incomplete
 *  restore silently poisons every later file in the worker (the
 *  order-dependent heisen-red of 2026-08-27). Build the variant definition
 *  with shallow spreads of the frozen original (`structuredClone` throws on
 *  `resolve()` closures) and hand it here; the restore is written once,
 *  here, instead of per-test.
 *
 *  Never call from production code: the window in which the registry serves
 *  the variant is exactly `fn`'s synchronous extent. */
export function withTemporaryDefinition<T>(
    def: RegistrableDefinition,
    fn: () => T
): T {
    const previous = registry.get(def.id);
    setRegistryEntry(def.id, def);
    try {
        return fn();
    } finally {
        if (previous) {
            setRegistryEntry(def.id, previous);
        } else {
            registry.delete(def.id);
        }
    }
}

/** The async twin of {@link withTemporaryDefinition}, for a test that drives a
 *  `game.ts` mutation handler (which awaits its store) while the variant is
 *  registered. Same restore, run once `fn` settles. Safe under `isolate:
 *  false` for the same reason the sync form is: a worker runs its files, and a
 *  file its tests, one at a time, so nothing else reads the registry inside
 *  the window. Never call from production code. */
export async function withTemporaryDefinitionAsync<T>(
    def: RegistrableDefinition,
    fn: () => Promise<T>
): Promise<T> {
    const previous = registry.get(def.id);
    setRegistryEntry(def.id, def);
    try {
        return await fn();
    } finally {
        if (previous) {
            setRegistryEntry(def.id, previous);
        } else {
            registry.delete(def.id);
        }
    }
}

// ADR 0054 — implicit keyword expansion. `fading N` / `vanishing N` cards
// declare only the keyword string; the seam injects the enter-with-counters
// entry and the synthesized upkeep/sacrifice triggers. Memoized by definition
// identity (a base def is expanded at most once) so the ~300 `getDefinition`
// call sites pay the parse cost only on the first read of each card. The memo
// keys on the raw registry/token object, so tokens (`maybeSynthesizeToken`,
// `createTokenCopyOf`) expand through the same seam as printed cards.
const expansionCache = new WeakMap<CardDefinition, ExpandedCardDefinition>();
/** Exported for the Oracle compiler's gold harness (`convex/oracle/gold.ts`),
 *  which must compare a COMPILED definition against a hand-written one after
 *  the same expansion the engine applies — otherwise every implicit-keyword
 *  card (exalted, prowess, fading N, …) reads as a compiler bug because the
 *  hand-written side has injected abilities the compiled side has not yet been
 *  through the seam to receive. Re-implementing the chain in the harness would
 *  be a second seam that drifts (ADR 0046). */
export const expandDefinition = (
    base: CardDefinition
): ExpandedCardDefinition => {
    const cached = expansionCache.get(base);
    if (cached) return cached;
    // ADR 0054 — chained keyword expansions. Each is a no-op unless its keyword
    // string is present, so order is irrelevant. Exalted/Prowess
    // inject triggered abilities from a bare `staticAbilities` string.
    // ADR 0078 — `chapterAbilities[]` (CR 715) desugars here too: the same
    // no-op-unless-declared shape, injecting the entry lore counter and the
    // chapter triggers. Hideaway N (CR 702.75) injects its ETB
    // "look at the top N, exile one face down" trigger the same way, and
    // Annihilator N (CR 702.86) its declare-attackers
    // "defending player sacrifices N permanents" trigger — one per declared
    // instance of the keyword (CR 702.86b).
    // Cascade (CR 702.85) injects its "when you cast this spell"
    // trigger the same way — also one per declared instance (CR 702.85c).
    // Firebending N (CR 702.189) its declare-attackers "add N {R}
    // that lasts until end of combat" trigger, likewise one per instance.
    // Bestow (CR 702.103, ADR 0084) injects its layer-4 type change from the
    // `bestow` COST field rather than from a keyword string — the field is the
    // declaration — so that the type line a bestowed object reads is a derived
    // continuous effect and not a stamp some cast path wrote.
    // `expandCompiledTriggers` runs INNERMOST so a compiled
    // card's rebuilt triggers are visible to every later expander exactly as a
    // hand-written card's are (a keyword expander must not see a different
    // ability set depending on where the trigger came from).
    // `expandCompiledStatics` sits beside it, one step further in, for the same
    // reason: a later expander reading `staticEffects` must not see a different
    // set depending on whether the card was compiled or hand-written.
    // Impending (CR 702.176) expands from its `"impending N"` keyword string
    // into the entry time counters, the layer-4 "not a creature" removal and
    // the end-step countdown trigger — Bestow's and Vanishing's shapes, joined.
    // Mobilize (CR 702.181, issue #2611) expands from its `"mobilize N"`
    // keyword string into the attack trigger — annihilator's/firebending's
    // shape, outermost because it reads only `staticAbilities`.
    // Ward (CR 702.21) expands from its `"ward <cost>"` string into the
    // counter-unless-pay trigger, for the same reason.
    // Changeling (CR 702.73) expands from its keyword string into the base
    // subtype line, and touches nothing another expander reads.
    // Cipher (CR 702.99) appends its encode step to the spell's own script,
    // and touches nothing another expander reads.
    const expanded = expandChangeling(
        expandWard(
            expandMobilize(
                expandImpending(
                    expandEchoCumulativeUpkeep(
                        expandBestow(
                            expandCascade(
                                expandCipher(
                                    expandFirebending(
                                        expandAnnihilator(
                                            expandHideaway(
                                                expandKeywordTriggers(
                                                    expandFadingVanishing(
                                                        // CR 717.2 (issue #3234) — the Class level bars (and
                                                        // CR 722.2 station striations, issue #10528, and
                                                        // CR 720 Case sections, issue #14349) sit
                                                        // beside `expandChapterAbilities`: both desugar a
                                                        // printed TEXT BOX SECTION declared as data, and
                                                        // both must run before any expander that reads the
                                                        // ability arrays they inject into.
                                                        expandCaseSections(
                                                            expandStationThresholds(
                                                                expandClassLevelBars(
                                                                    expandChapterAbilities(
                                                                        expandCompiledTriggers(
                                                                            expandCompiledStatics(
                                                                                // CR 614.1a — the compiled
                                                                                // "shuffle it into its owner's
                                                                                // library instead" flag, rebuilt
                                                                                // innermost beside the other
                                                                                // compiled descriptors.
                                                                                expandShuffleFromAnywhere(
                                                                                    expandDamagePreventionCounterRemoval(
                                                                                        expandControllerDamagePrevention(
                                                                                            expandDamageLifeFloor(
                                                                                                expandDamageAsCounters(
                                                                                                    expandCompiledReplacements(
                                                                                                        base
                                                                                                    )
                                                                                                )
                                                                                            )
                                                                                        )
                                                                                    )
                                                                                )
                                                                            )
                                                                        )
                                                                    )
                                                                )
                                                            )
                                                        )
                                                    )
                                                )
                                            )
                                        )
                                    )
                                )
                            )
                        )
                    )
                )
            )
        )
    );
    // Extort (CR 702.101a) reads the expanded `staticEffects`, so it sits outside
    // `expandCompiledStatics`: a compiled static grant gets its trigger too.
    // Ingest (CR 702.115) expands from its bare string into the combat-damage
    // trigger, reading only `staticAbilities`. Undaunted (CR 702.125) likewise,
    // into its self-host cost reduction. Demonstrate (CR 702.144) likewise, into
    // its cast trigger. Suspend (CR 702.62a) expands from its `"suspend N"`
    // string into its two exile-zone triggers, reading only `staticAbilities`.
    // Modular (CR 702.43) expands from its `"modular N"` string into its entry
    // counters and its dies trigger, reading only `staticAbilities`. Sunburst
    // (CR 702.44) expands from its bare string into its entry counters and the
    // mana-spent capture they count, reading `staticAbilities` and `types`.
    // Three Equipment keywords expand from their bare strings into the
    // self-ETB create-and-attach trigger, reading `staticAbilities` and the
    // existing triggers (issue #12103).
    // Living weapon is CR 702.92a.
    // For Mirrodin! is CR 702.163a.
    // Job select is CR 702.182a.
    // Ravenous (CR 702.156) expands from its bare string into its "X" entry
    // counters and its intervening-if draw trigger, reading only
    // `staticAbilities`.
    const withKeywords = expandRavenous(
        expandEquipmentAttachTokens(
            expandSunburst(
                expandModular(
                    expandSuspend(
                        expandDemonstrate(
                            expandUndaunted(
                                expandIngest(
                                    expandExtort(
                                        expandMentor(
                                            expandRiot(expandUnleash(expanded))
                                        )
                                    )
                                )
                            )
                        )
                    )
                )
            )
        )
    );
    expansionCache.set(base, withKeywords);
    // An expanded definition is a FIXED POINT of the seam: a reader handed
    // one (the Bot's reach is handed either form) expands it again to get
    // itself, never a second copy of every keyword-injected ability.
    expansionCache.set(withKeywords, withKeywords);
    return withKeywords;
};

// Issue #4165 (PRD #4161) — the LAZY source behind the resident map. When
// one is installed (`catalogue.ts`, at module load, reading the Definition
// Index — issue #4856), a miss in `registry` asks it before token synthesis:
// resident entry, then the source, then `maybeSynthesizeToken`. The source
// answers a hand-written id before a compiled one, so a hand-written
// definition keeps winning over a compiled row for the same card (ADR 0108),
// and a token pays nothing new.
//
// A row the source returns is registered through `preloadDefinitions`, the
// SAME batch funnel the eager path uses, so its derived faces (the `#`-suffixed
// inset-spell / split-half / modal-back twins) are derived by the same code,
// and the static-kind indexes `setRegistryEntry` keeps stay true. Registering
// is also the per-request memo: the next lookup of that id is a map hit.
type DefinitionSource = (cardId: string) => CardDefinition | null;
let definitionSource: DefinitionSource | null = null;
/** Every id the source can serve, in catalogue order — what
 *  {@link registeredDefinitions} enumerates before the resident map, so a
 *  catalogue-wide reader still sees definitions nobody has looked up yet. */
let sourceIds: (() => Iterable<string>) | null = null;

/** Install the lazy definition source (issue #4165), with the ids it serves
 *  (issue #4856). `null` uninstalls it. */
export function setLazyDefinitionSource(
    source: DefinitionSource | null,
    ids: (() => Iterable<string>) | null = null
): void {
    definitionSource = source;
    sourceIds = source === null ? null : ids;
}

function resolveFromSource(cardId: string): CardDefinition | undefined {
    if (definitionSource === null) return undefined;
    // A derived face resolves through its PARENT: the twin is minted by the
    // derivation `preloadDefinitions` runs, never stored. A parent that is
    // already resident registered its twins with it, so a miss here is an id
    // no derivation mints.
    // (A parent made resident by the test-only `withTemporaryDefinition` swap
    // brings no twins, so a twin lookup under the swap misses here — swap the
    // twin itself, as the eager path already requires.)
    const parentId = parentIdOfTwin(cardId);
    if (parentId !== undefined && registry.has(parentId)) return undefined;
    const row = definitionSource(parentId ?? cardId);
    if (row === null) return undefined;
    preloadDefinitions([row]);
    return registry.get(cardId);
}

// CR 709.5 (ADR 0123 §1) — a PERMANENT split card's lock-state definitions,
// memoised per parent OBJECT so a test's `withTemporaryDefinition` swap of the
// parent never serves a definition derived from the one it replaced.
const lockStateDefinitions = new WeakMap<
    CardDefinition,
    Map<string, CardDefinition>
>();

/** CR 709.5 — synthesis on lookup of a `${parent}#room:…` id, the way
 *  {@link maybeSynthesizeToken} builds a token from a structured id. NEVER
 *  registered: the derived definition lives in a memo beside the registry, so
 *  no enumerator (`registeredDefinitions`, `catalogueDefinitions`, the card
 *  index, a census) can see it — 30 Rooms put no 90 entries anywhere. The
 *  parent resolves through `resolveRaw`, so a client that has fetched only
 *  the parent (`definitionManifest.ts` names the parent of every twin id)
 *  derives the same object. Null for every other id. */
function maybeSynthesizeLockState(cardId: string): CardDefinition | null {
    const lockState = lockStateOfDefinitionId(cardId);
    if (!lockState) return null;
    const parent = resolveRaw(lockState.parentId);
    if (!parent) return null;
    let byId = lockStateDefinitions.get(parent);
    if (!byId) {
        byId = new Map();
        lockStateDefinitions.set(parent, byId);
    }
    const memo = byId.get(cardId);
    if (memo) return memo;
    const def = lockStateDefinition(parent, lockState.unlocked);
    if (!def || def.id !== cardId) return null;
    byId.set(cardId, def);
    return def;
}

const resolveRaw = (cardId: string): CardDefinition | null =>
    registry.get(cardId) ??
    resolveFromSource(cardId) ??
    maybeSynthesizeLockState(cardId) ??
    maybeSynthesizeToken(cardId);

export const getDefinition = (cardId: string): ExpandedCardDefinition => {
    const card = resolveRaw(cardId);
    if (!card) {
        throw new Error(`Card not found: ${cardId}`);
    }
    return expandDefinition(card);
};

/** Every definition the runtime registry currently holds, in hydration order,
 *  yielded lazily and routed through the same `expandDefinition` memo
 *  `getDefinition` uses — so a keyword card arrives EXPANDED (ADR 0054) and is
 *  the SAME object `getDefinition(def.id)` returns.
 *
 *  Only the entry whose key IS the definition's own id is yielded, so a
 *  derived face registered under another key is not repeated. The catalogue
 *  comes first, in Definition Index order (issue #4856), resolved as it is
 *  yielded — which is what makes a "first match wins" consumer deterministic
 *  whatever has been looked up before it.
 *
 *  Lazy on purpose. This is the registry-side sibling of `catalogue.ts`'s
 *  `getAllCards()`, which eagerly expands all ~1900 definitions and — being
 *  catalogue-scoped — is deliberately absent from the client entry
 *  (`client.ts`). A consumer that stops at the first hit should not have to
 *  pull the catalogue in to get one name.
 *
 *  The catalogue's side-effect import is the caller's problem, exactly as it
 *  is for `getDefinition`: it is what installs the lazy source. */
export function* registeredDefinitions(): Generator<ExpandedCardDefinition> {
    // Issue #4856 — the lazy source's ids first: with definitions resolved on
    // first request, the map holds only what has been asked for, and a
    // catalogue-wide reader must not depend on that. Then everything else the
    // map holds (a runtime token, the face-down sentinel, a client's fetched
    // compiled rows), once.
    const listed = new Set<string>();
    yield* walkSourceDefinitions(listed);
    // oxlint-disable-next-line tolaria/no-for-of -- a Map/Set with an early exit, which forEach cannot take (issue #10126)
    for (const [id, def] of registry) {
        if (id === def.id && !listed.has(id)) yield expandDefinition(def);
    }
}

/** The CATALOGUE half of {@link registeredDefinitions}, and nothing else: every
 *  id the lazy source serves, in Definition Index order, each followed by the
 *  derived faces (`#`-suffixed twins) its preload registered — never an entry
 *  that is merely RESIDENT (a runtime token, the face-down sentinel, a
 *  definition a test registered).
 *
 *  The population a catalogue CENSUS reads (issue #7873). The node test
 *  projects run `isolate: false`, so the resident map is shared by every file
 *  a worker runs: a census over {@link registeredDefinitions} measured the
 *  catalogue PLUS whatever synthetic cards an earlier file had registered,
 *  and went red or green by scheduling. Throws when no source is installed —
 *  a census over an empty catalogue would pass vacuously. */
export function* catalogueDefinitions(): Generator<ExpandedCardDefinition> {
    if (sourceIds === null) {
        throw new Error(
            "catalogueDefinitions: no lazy definition source installed — import the catalogue first"
        );
    }
    yield* walkSourceDefinitions(new Set<string>());
}

function* walkSourceDefinitions(
    listed: Set<string>
): Generator<ExpandedCardDefinition> {
    if (sourceIds === null) return;
    // oxlint-disable-next-line tolaria/no-for-of -- an iterable or generator, not an array (issue #10126)
    for (const id of sourceIds()) {
        listed.add(id);
        const def = resolveRaw(id);
        if (!def || def.id !== id) continue;
        yield expandDefinition(def);
        const twinIdList = twinIdsByParent.get(id) ?? [];
        for (let i = 0; i < twinIdList.length; i++) {
            const twinId = twinIdList[i];
            const twin = registry.get(twinId);
            if (twin?.id !== twinId || listed.has(twinId)) continue;
            listed.add(twinId);
            yield expandDefinition(twin);
        }
    }
}

/** The ids whose definition is RESIDENT — registered, by a preload or by a
 *  lazy-source resolution — in registration order. Unlike
 *  {@link registeredDefinitions} it resolves nothing: the observable a test
 *  reads to prove that loading the catalogue made nothing resident (issue
 *  #4856), or that a request materialised only the cards it touched. */
export function* residentDefinitionIds(): Generator<string> {
    // oxlint-disable-next-line tolaria/no-for-of -- a Map/Set with an early exit, which forEach cannot take (issue #10126)
    for (const [id, def] of registry) {
        if (id === def.id) yield id;
    }
}

/** Non-throwing variant. Returns null when the id isn't in the registry — used
 *  by subsystems that operate best-effort (layer system, test fixtures). */
export const tryGetDefinition = (
    cardId: string
): ExpandedCardDefinition | null => {
    const card = resolveRaw(cardId);
    return card ? expandDefinition(card) : null;
};

// Break the set-module ↔ registry import cycle: inject a colour-defining cost
// lookup into the (cycle-free) lookup module so set runtime code can derive an
// permanent's colours from its slim `{ id }` reference (CR 202.2). A devoid
// card's cost defines no colour (CR 702.114a).
setColorDefiningCostLookup((cardId) => {
    const def = tryGetDefinition(cardId);
    return def && !hasDevoid(def) ? def.manaCost : undefined;
});
// CR 205.4a — inject the printed-supertype lookup so snow-matters predicates
// resolve live snow status off a slim `{ id }` reference (cycle-free).
setCardSupertypeLookup((cardId) => tryGetDefinition(cardId)?.supertypes);

/** Registers a synthetic `CardDefinition` for a token (CR 111, 707.1).
 *  Tokens have no Scryfall print — their definition is derived from the
 *  effect that creates them. Idempotent: calling twice with the same id
 *  is a no-op so multiple `createToken` invocations share one entry. */
export const registerTokenDefinition = (def: RegistrableDefinition): void => {
    if (registry.has(def.id)) return;
    setRegistryEntry(def.id, def);
};

/** Content-derived id for a synthesized token CardDefinition (CR 707.1). Two
 *  `createToken` calls with the same spec shape share one definition entry
 *  (and thus one image / one frontend lookup); two specs that differ on any
 *  field get two distinct ids. Stable across replays. The optional 9th
 *  segment is an `imagePrintId` (Scryfall UUID of a printed token) so the
 *  client lazy-synthesizer (`maybeSynthesizeToken`, below — the DECODE
 *  counterpart of this ENCODE) can recover the same image link without a
 *  separate registration call. Co-located with `maybeSynthesizeToken` (not
 *  `gre/state.ts`, where `createTokenPermanents` calls it) because it's the
 *  encode half of one shared codec — the id format both directions must
 *  agree on, including a synthesized BACK-face definition (`gre/transform.ts`
 *  reuses this SAME function, issue #1210) so the client's existing decoder
 *  picks up a transformed permanent's new face for free, no second codec. */
export function tokenDefinitionId(spec: TokenSpec): string {
    const parts = [
        spec.name,
        spec.types.join(","),
        (spec.subtypes ?? []).join(","),
        (spec.supertypes ?? []).join(","),
        spec.power ?? "",
        spec.toughness ?? "",
        (spec.colors ?? []).join(""),
        (spec.staticAbilities ?? []).join(","),
        // 9th segment (index 8): the printed-token Scryfall id, kept in place so
        // existing decoders that read `parts[8]` as the image print id are
        // unaffected.
        spec.imagePrintId ?? "",
        // 10th segment (index 9): CR 611 static-effect KEYS present on the
        // token (`TokenStaticEffectKey` — Tetravite's "can't be enchanted"
        // guard, the Construct's artifact-count CDA). A token carrying a static
        // effect is a distinct definition shape, so its presence must feed the
        // content hash. Keys, not effect KINDS as this segment once held: the
        // predicates are closures and can't be serialized, so the decoder has
        // to rebuild them from a named factory, and a bare kind ("pt-cda") does
        // not name one — it decoded to NOTHING for every shape but the single
        // hand-mapped guard. `resolveTokenStaticEffects` reads this same
        // segment back through the one shared table. Empty when the token has
        // no continuous effects (back-compat: a 9-segment id without this
        // trailing segment decodes as "no effects").
        (spec.staticEffectKeys ?? []).join(","),
        // 11th segment (index 10, issues #1191 + #778): the token's activated
        // abilities (Investigate's Clue: "{2}, Sacrifice this token: Draw a
        // card."; a functional Treasure's sacrifice-for-mana ability),
        // JSON-encoded (they are plain data — an `EffectTokenSpec` ability
        // carries only `id`/`cost`/`oracleText`/`useStack`/`effects`, no
        // closures) and URI-escaped so a `|` inside oracle text or an effect
        // string can never be confused with the segment delimiter. A token
        // WITH an activated ability gets a distinct definition from one
        // without (and from one with different abilities — the full JSON
        // subsumes an id-only key). Empty when the token has none (back-compat:
        // a 10-segment id without this trailing segment decodes as "no
        // abilities").
        spec.activatedAbilities && spec.activatedAbilities.length > 0
            ? encodeURIComponent(JSON.stringify(spec.activatedAbilities))
            : "",
        // 12th segment (index 11, issue #1210, CR 712) — the token's BACK
        // face (a double-faced token, e.g. the Incubator, OR a synthesized
        // back-face "token" itself — `gre/transform.ts` builds a TokenSpec
        // from `CardBackFace` and reuses this same function, so a
        // transformed permanent's id decodes through the SAME client-side
        // path as any other token; a back face is never itself given a
        // further `backFace`, so this segment is always empty for one).
        // JSON-encoded + URI-escaped like `activatedAbilities` above; a token
        // WITH a back face gets a distinct definition from one without (and
        // from one with a DIFFERENT back face). `entersWith.counters` is
        // deliberately NOT folded in here — it stamps counters onto each
        // created INSTANCE, not a characteristic of the shared definition,
        // so two specs differing only in entersWith counts still share one
        // definition (and thus one image / one frontend lookup). Empty when
        // the token has no back face (back-compat: an 11-segment id without
        // this trailing segment decodes as "no back face").
        spec.backFace ? encodeURIComponent(JSON.stringify(spec.backFace)) : "",
        // 13th segment (index 12, issue #1595) — which face `imagePrintId`
        // (the 9th segment above) itself renders. Only ever `"back"`, stamped
        // by `backFaceAsTokenSpec` (`gre/transform.ts`) when reshaping a
        // `CardBackFace` with its own `imagePrintId` — a real double-faced
        // Scryfall print shares ONE id across both faces, each served under
        // its own `front/`/`back/` CDN path (`src/lib/images.ts`). Folding it
        // into THIS content-derived id (not a separate out-of-band flag on
        // the registered `CardDefinition`) is what lets a client that never
        // ran the server-side `registerTokenDefinition` call — the ordinary
        // case, since `transformPermanent` runs server-side only — still
        // decode "back" from the wire `card.card.id` string alone via
        // `maybeSynthesizeToken` below. Empty when the face is front
        // (back-compat: a 12-segment id without this trailing segment
        // decodes as "front").
        spec.imagePrintFace ?? "",
        // 14th segment (index 13, issue #2380, CR 306.5b) — the spec's
        // PLANESWALKER starting loyalty. Reached only through
        // `backFaceAsTokenSpec` (`gre/transform.ts`) today: the ORI flip-walker
        // cycle's back face is a planeswalker, and CR 306.5b's entry placement
        // reads `CardDefinition.loyalty` off the definition the entering
        // permanent points at. That definition is the synthesized back face, so
        // unless loyalty rides this id a decode-only rebuild (cold isolate,
        // client-side engine run) hands back a planeswalker with no starting
        // loyalty. Empty when the spec has none (back-compat: a 13-segment id
        // without this trailing segment decodes as "no loyalty").
        spec.loyalty ?? "",
        // 15th segment (index 14, issue #2364, CR 707.2) — the token's OWN
        // triggered abilities (Pest Infestation's "when this token dies, you
        // gain 1 life"). Encoded by `id`/`oracleText`/`event` ALWAYS, PLUS
        // `effects` whenever the built ability carries one (review of #2426 —
        // encoding only `id`/`oracleText`/`event` let two specs whose
        // triggers differ ONLY in the ability BODY collide on one content
        // hash: the second registration silently resolved to the first's
        // `effects`). `effects` is present whenever the ability was built via
        // `enteredTrigger`/`diedTrigger`'s `effects:` param rather than
        // `resolve:` — always true for the DSL surface
        // (`EffectTokenSpec.triggeredAbilities` → `resolveTokenTriggered-
        // Abilities`, where `TokenTriggeredAbility.effects` is required at
        // authoring time), and true for a `resolve()`-authored
        // `TokenSpec.triggeredAbilities` entry too if IT happens to reuse the
        // same `effects:`-built factories directly. JSON-pure either way, so
        // it rides the id string fine — mirrors `activatedAbilities` above,
        // which already encodes full JSON specifically to avoid this same
        // collision class. `matches` itself still can never ride the id
        // string (a closure, not data); `maybeSynthesizeToken` below rebuilds
        // it through the SAME `resolveTokenTriggeredAbilities` factory
        // whenever `effects` survived, so an `effects:`-built token trigger
        // is a REAL, firing ability even on a cold decode, not a
        // display-only stub. An ability built via `resolve:` (no `effects`
        // field at all — the common shape for the closure-bearing surface)
        // still degrades to the stub — nothing to rebuild from, honestly
        // reflected by omitting the segment. Still distinguishes a token
        // WITH a trigger from one without, for content-hash purposes. Empty
        // when the token has none (back-compat: a 14-segment id without this
        // trailing segment decodes as "no triggered abilities").
        spec.triggeredAbilities && spec.triggeredAbilities.length > 0
            ? encodeURIComponent(
                  JSON.stringify(
                      spec.triggeredAbilities.map((a) => ({
                          id: a.id,
                          oracleText: a.oracleText,
                          event: a.event,
                          ...(a.effects ? { effects: a.effects } : {}),
                          ...(a.targetRequirement
                              ? { targetRequirement: a.targetRequirement }
                              : {}),
                      }))
                  )
              )
            : "",
        // 16th segment (index 15, issue #2492, CR 614.1c / 707.2) — the token's
        // "as it enters" choices (ADR 0100 D3). Unlike `entersWith.counters`
        // above, this IS a characteristic of the shared definition: it is a
        // copiable value (CR 707.2), so a permanent entering as a copy of this
        // token owes the SAME choices (CR 707.6) and must be able to discover
        // them off the definition alone. JSON-pure, encoded like
        // `activatedAbilities`. Empty for every token in the catalogue today —
        // slice 1 wires no card — so no existing token id changes (back-compat:
        // a 15-segment id without this trailing segment decodes as "no
        // as-enters choices").
        spec.entersWith?.asEnters && spec.entersWith.asEnters.length > 0
            ? encodeURIComponent(JSON.stringify(spec.entersWith.asEnters))
            : "",
    ];
    // 17th segment (index 16, issue #1863, CR 702.122b) — the token's "crews
    // Vehicles as though its power were N greater" rider (Shorikai's Pilot
    // token). A characteristic of the shared definition, so a token WITH the
    // rider is a distinct shape from one without. A bare number like
    // `power`/`loyalty`. Appended ONLY when present — unlike the segments
    // above — so every token id minted without the rider stays byte-identical
    // (persisted states, scenario specs) and a 16-segment id decodes as "no
    // bonus".
    // 18th segment (index 17, issue #8168, CR 202.1b) — the mana cost the
    // creating effect specifies (the Gingerbrute token's {1}), JSON-encoded like
    // `activatedAbilities`. Appended only when present, holding the 17th slot
    // empty, so every other token id stays byte-identical.
    // 19th segment (index 18, CR 715.2) — a Saga back face's chapter
    // abilities, JSON like `activatedAbilities`. Appended only when present,
    // holding the 17th and 18th slots empty, so every other id stays
    // byte-identical.
    const chapters =
        spec.chapterAbilities && spec.chapterAbilities.length > 0
            ? spec.chapterAbilities
            : undefined;
    // 20th segment (index 19, issue #9434, CR 614.1c / 707.2) — the
    // definition's own "enters with N counters" ability
    // (`copiableEntersWithCounters`, a back face's `CardBackFace.entersWith`),
    // JSON like `activatedAbilities`. Unlike `entersWith.counters` (index 11's
    // note) it IS a characteristic of the shared definition. Appended only
    // when present, like the three before it.
    const copiableCounters =
        spec.copiableEntersWithCounters &&
        spec.copiableEntersWithCounters.length > 0
            ? spec.copiableEntersWithCounters
            : undefined;
    // 21st segment (index 20, CR 702.5a) — an Aura token's enchant ability
    // (`TokenSpec.enchant`), comma-joined card types. Appended only when
    // present, like the four before it.
    // The trailing optional segments, in index order: each is written only
    // when it or a LATER one is present (earlier absent ones hold their slot
    // empty), so an id minted without any of them stays byte-identical.
    const optionalTail: string[] = [
        spec.crewPowerBonus !== undefined ? String(spec.crewPowerBonus) : "",
        spec.manaCost ? encodeURIComponent(JSON.stringify(spec.manaCost)) : "",
        chapters ? encodeURIComponent(JSON.stringify(chapters)) : "",
        copiableCounters
            ? encodeURIComponent(JSON.stringify(copiableCounters))
            : "",
        (spec.enchant ?? []).join(","),
        // 22nd segment (index 21, CR 702.171c) — the saddle-power rider.
        spec.saddlePowerBonus !== undefined
            ? String(spec.saddlePowerBonus)
            : "",
    ];
    let lastPresent = optionalTail.length - 1;
    while (lastPresent >= 0 && optionalTail[lastPresent] === "") lastPresent--;
    parts.push(...optionalTail.slice(0, lastPresent + 1));
    return `token:${parts.join("|")}`;
}

/** CR 702.5a — a token's enchant ability as its synthesized definition carries
 *  it: the `targetRequirement` a printed Aura declares, the one field
 *  `resolveEnchantRestriction` reads a printed enchant clause from. Shared by
 *  the registration (`createTokenPermanents`) and the cold decode. */
export function tokenEnchantRequirement(
    enchant: readonly CardType[] | undefined
): Pick<ExpandedCardDefinition, "targetRequirement"> {
    if (!enchant?.length) return {};
    return {
        targetRequirement: {
            type: enchant.length === 1 ? enchant[0] : enchant.slice(),
            count: 1,
        },
    };
}

/** The enchant types a token id encodes (its 21st segment). */
function tokenEnchantOfParts(parts: readonly string[]): CardType[] {
    return (parts[20] ?? "").split(",").filter(Boolean) as CardType[];
}

/** Sentinel definition id for a face-down permanent (CR 708.2): a 2/2
 *  colourless nameless vanilla creature with no abilities. A face-down
 *  instance's `card.id` is swapped to this id (the real id is retained in
 *  `CardInstanceState.faceDownOf` for the turn-up), so every def-derived
 *  characteristic reader — colours, abilities, static effects — sees the
 *  vanilla 2/2 automatically. Registered in the lookup map only, NOT a set
 *  export, so it never enters the card pool or the catalogue guard tests. */
export const FACE_DOWN_CARD_ID = "face-down:2-2-vanilla";

/** CR 708.4 / ADR 0013 (issue #2072) — do the sentinel's turn-up
 *  replacements below apply to `self`? They are Illusionary Mask's printed
 *  rider ("If the creature that spell becomes as it resolves has not been
 *  turned face up and would assign or deal damage, be dealt damage, or become
 *  tapped, instead it's turned face up and …"), so they
 *  belong to a permanent CAST face down by such an effect and to nothing else:
 *  a morph (CR 702.37) or a manifested permanent (CR 701.40) attacks, blocks
 *  and is dealt damage as a face-down 2/2 and turns up only through its own
 *  special action. An ABSENT producer is state persisted before issue #2904,
 *  which keeps the behaviour it was saved with. */
function turnsUpLikeCastFaceDown(self: { faceDownBy?: string }): boolean {
    return (
        self.faceDownBy === undefined || self.faceDownBy === "cast-face-down"
    );
}

setRegistryEntry(FACE_DOWN_CARD_ID, {
    id: FACE_DOWN_CARD_ID,
    name: "Face-down creature",
    // Rarity is a property of a printing (CR 206); a face-down permanent is
    // not a printed object, so its sentinel def carries a nominal "common".
    rarity: "common",
    manaCost: {},
    types: ["Creature"],
    power: 2,
    toughness: 2,
    // CR 708.9 / ADR 0013 — turn-up replacements. These ride the sentinel def
    // so EVERY face-down permanent inherits them automatically (the engine
    // collects replacement effects from a permanent's presented card def, which
    // for a face-down permanent is this sentinel). The moment a face-down
    // creature would deal damage, be dealt damage, or become tapped, it is
    // turned face up first and the original event proceeds against its real
    // self. Turn-up clears the face-down marker, so each effect fires at most
    // once (on the next event the permanent presents its real def, not this
    // one). Implemented in #124.
    replacementEffects: [
        {
            // Would DEAL damage → turn up, then deal damage with real power.
            id: "face-down-turnup-deal-damage",
            oracleText:
                "If this creature would deal damage, turn it face up, then it deals that damage.",
            eventKind: "damage",
            damageEffectKind: "other",
            appliesTo: (event, self) =>
                turnsUpLikeCastFaceDown(self) &&
                event.kind === "damage" &&
                event.sourceInstanceId === self.id,
            replace: (event, ctx) => {
                const { power } = ctx.turnSelfFaceUp();
                if (event.kind !== "damage") return { kind: "modified", event };
                return {
                    kind: "modified",
                    event: { ...event, amount: power },
                };
            },
        },
        {
            // Would BE DEALT damage → turn up, then damage applies vs real
            // toughness (lethal is checked against effective toughness later).
            id: "face-down-turnup-be-dealt-damage",
            oracleText:
                "If this creature would be dealt damage, turn it face up, then the damage is dealt.",
            eventKind: "damage",
            damageEffectKind: "other",
            appliesTo: (event, self) =>
                turnsUpLikeCastFaceDown(self) &&
                event.kind === "damage" &&
                event.target.type === "permanent" &&
                event.target.id === self.id,
            replace: (event, ctx) => {
                ctx.turnSelfFaceUp();
                return { kind: "modified", event };
            },
        },
        {
            // Would become TAPPED → turn up, then it becomes tapped.
            id: "face-down-turnup-tap",
            oracleText:
                "If this creature would become tapped, turn it face up, then it becomes tapped.",
            eventKind: "tap",
            appliesTo: (event, self) =>
                turnsUpLikeCastFaceDown(self) &&
                event.kind === "tap" &&
                event.cardInstanceId === self.id,
            replace: (event, ctx) => {
                ctx.turnSelfFaceUp();
                return { kind: "modified", event };
            },
        },
    ],
});

/** CR 701.58a — the sentinel definition id for a CLOAKED permanent: "a 2/2
 *  face-down creature card with ward {2}, no name, no subtypes, and no mana
 *  cost". The {@link FACE_DOWN_CARD_ID} swap with one more characteristic, so
 *  every def-derived reader sees the ward the same way it sees the vanilla
 *  2/2: the `"ward {2}"` keyword string expands at the `getDefinition` seam
 *  into the CR 702.21a trigger (`expandWard`), and a CR 707.2 copy of a cloaked
 *  permanent presents this id and copies the ward with it. Registered in the
 *  lookup map only, never a set export. */
export const FACE_DOWN_WARD_CARD_ID = "face-down:2-2-ward-2";

setRegistryEntry(FACE_DOWN_WARD_CARD_ID, {
    id: FACE_DOWN_WARD_CARD_ID,
    name: "Face-down creature",
    // A face-down permanent is not a printed object (CR 206): nominal rarity.
    rarity: "common",
    manaCost: {},
    types: ["Creature"],
    power: 2,
    toughness: 2,
    staticAbilities: ["ward {2}"],
});

/** CR 708.2 — is `cardId` one of the face-down sentinel definitions (the
 *  vanilla 2/2, or the CR 701.58a cloaked 2/2 with ward {2})? The one question
 *  every reader asks that must not care WHICH face-down body an object has. */
export function isFaceDownSentinelId(cardId: string | undefined): boolean {
    return cardId === FACE_DOWN_CARD_ID || cardId === FACE_DOWN_WARD_CARD_ID;
}

/** CR 712.6d — the back face a registry row presents. The registry holds a
 *  compiled row raw, its back face's triggers still descriptors, so the face
 *  (its closures, and the id its content derives) is read off the expansion;
 *  `expandDefinition` is memoised, so these are the card's own objects. */
const expandedBackFaceOf = (
    def: CardDefinition
): ExpandedCardBackFace | undefined =>
    def.backFace && expandDefinition(def).backFace;

/** CR 712.6d (issue #3249) — the triggered abilities, closures intact, of the
 *  PRINTED nonmodal back face whose content-derived id is `cardId`, or
 *  undefined when no printed card declares that face. A transformed
 *  permanent presents its back face through the token codec, and a cold
 *  decode of that id can rebuild a trigger only for the three
 *  `TokenTriggeredEventKind`s — anything else (a `PHASE_BEGIN` trigger, a
 *  targeted trigger) would come back as a never-firing stub. A back face is
 *  not a token: the card that declares it is in this same registry, so the
 *  real ability objects are recoverable instead of reconstructed. Asks the
 *  Definition Index first (issue #4856): it names the declaring card for every
 *  printed definition, resolved or not. Then scans the printed definitions the
 *  map holds that the index does not cover (a client's fetched compiled rows,
 *  a test's registration). Only on a registry miss (the result is memoized
 *  with the synthesized definition). */
function printedBackFaceTriggers(
    cardId: string
): TriggeredAbility[] | undefined {
    const ownerId = printedBackFaceOwner?.(cardId);
    if (ownerId !== undefined) {
        const owner = registry.get(ownerId) ?? resolveFromSource(ownerId);
        const triggers = owner && expandedBackFaceOf(owner)?.triggeredAbilities;
        if (triggers?.length) return triggers;
    }
    // oxlint-disable-next-line tolaria/no-for-of -- a Map/Set with an early exit, which forEach cannot take (issue #10126)
    for (const [id, def] of registry) {
        const backFace = expandedBackFaceOf(def);
        if (id !== def.id || !backFace?.triggeredAbilities?.length) continue;
        if (!isTokenCodecBackFace(backFace)) continue;
        if (tokenDefinitionId(backFaceAsTokenSpec(backFace)) === cardId) {
            return backFace.triggeredAbilities;
        }
    }
    return undefined;
}

/** The Definition Index's printed back-face lookup (issue #4856): a back
 *  face's content-derived token id → the id of the printed card declaring it.
 *  Installed by `catalogue.ts`; `null` in a graph with no catalogue. */
let printedBackFaceOwner: ((tokenId: string) => string | undefined) | null =
    null;

/** Install the printed back-face lookup. `null` uninstalls it. */
export function setPrintedBackFaceIndex(
    lookup: ((tokenId: string) => string | undefined) | null
): void {
    printedBackFaceOwner = lookup;
}

/** CR 202.1b / 202.3a — a token's mana cost and colours on its synthesized
 *  definition. A token has NO mana cost (mana value 0, no mana symbols for
 *  devotion, CR 700.5) unless the creating effect specifies one; its colours
 *  are the ones the effect defines (CR 111.3 / 105.2), carried on the colour
 *  indicator `getCardColors` / `printedCardColors` already union with the
 *  cost's, so layer 5 (CR 613.1e) still overrides them. The ONE choice both
 *  producers make: token creation and the cold decode of a `token:` id. */
export function tokenCostAndColors(
    colors: readonly Color[] | undefined,
    specifiedCost: ManaCost | undefined
): Pick<CardDefinition, "manaCost" | "colorIndicator"> {
    return {
        manaCost: specifiedCost ? { ...specifiedCost } : {},
        ...(colors?.length ? { colorIndicator: [...colors] } : {}),
    };
}

/** Lazy synthesis of a token CardDefinition from a content-derived id
 *  (e.g. `token:Wasp|Artifact,Creature|Insect||1|1||flying`). Server-side
 *  registrations from `createToken` cover the canonical case, but the
 *  client bundle has a separate registry — when a projected token instance
 *  references an id we don't know, parse the parts back into a definition
 *  on demand and memoize it. Returns null for non-token ids. */
function maybeSynthesizeToken(cardId: string): ExpandedCardDefinition | null {
    if (!cardId.startsWith("token:")) return null;
    const body = cardId.slice("token:".length);
    const parts = body.split("|");
    if (parts.length < 8) return null;
    const [
        name,
        typesRaw,
        subtypesRaw,
        supertypesRaw,
        powerRaw,
        toughnessRaw,
        colorsRaw,
        staticAbilitiesRaw,
        imagePrintIdRaw,
        // CR 611 — static-effect KEYS present on the token (see
        // `tokenDefinitionId`). Trailing 10th segment; empty / absent for
        // tokens without continuous effects (back-compat with the pre-Tetravus
        // 9-segment ids, which have no trailing effects segment).
        staticEffectsRaw,
        // CR 707.2 (issue #1191) — the token's activated abilities
        // (Investigate's Clue), URI-escaped JSON (see `tokenDefinitionId`).
        // Trailing 11th segment; empty / absent for tokens without activated
        // abilities (back-compat with pre-#1191 10-segment ids).
        activatedAbilitiesRaw,
        // CR 712 (issue #1210) — the token's BACK face (a double-faced
        // token, e.g. the Incubator), URI-escaped JSON (see
        // `tokenDefinitionId`). Trailing 12th segment; empty / absent for
        // tokens without a back face (back-compat with pre-#1210
        // 11-segment ids).
        backFaceRaw,
        // Issue #1595 — which face `imagePrintId` (9th segment above)
        // renders: `"back"` for a synthesized back-face definition
        // (`gre/transform.ts`'s `backFaceAsTokenSpec`), empty/absent for
        // front (see `tokenDefinitionId`). Trailing 13th segment; empty /
        // absent for tokens predating #1595 (back-compat with pre-#1595
        // 12-segment ids, which decode as "front").
        imagePrintFaceRaw,
        // CR 306.5b (issue #2380) — PLANESWALKER starting loyalty (see
        // `tokenDefinitionId`). Trailing 14th segment; empty / absent for every
        // non-planeswalker spec and for ids predating #2380 (back-compat with
        // 13-segment ids, which decode as "no loyalty").
        loyaltyRaw,
        // CR 707.2 (issue #2364) — the token's own triggered abilities,
        // URI-escaped JSON of `{id, oracleText, event, effects?}` (see
        // `tokenDefinitionId`). Trailing 15th segment; empty / absent for
        // tokens without a triggered ability (back-compat with pre-#2364
        // 14-segment ids).
        triggeredAbilitiesRaw,
    ] = parts;
    // CR 702.122b (issue #1863) — the crew-power rider (see
    // `tokenDefinitionId`): the trailing 17th segment (index 16; the 16th is
    // the as-enters choices, not rebuilt here). Absent for every token without
    // it (back-compat with pre-#1863 16-segment ids).
    const crewPowerBonusRaw = parts[16];
    // CR 702.171c — the saddle twin, the 22nd segment (index 21).
    const saddlePowerBonusRaw = parts[21];
    const types = typesRaw.split(",").filter(Boolean) as CardType[];
    const subtypes = subtypesRaw.split(",").filter(Boolean);
    const supertypes = supertypesRaw.split(",").filter(Boolean) as
        | CardSupertype[]
        | [];
    const power = powerRaw === "" ? undefined : Number(powerRaw);
    const toughness = toughnessRaw === "" ? undefined : Number(toughnessRaw);
    const colors = colorsRaw.split("").filter(Boolean) as Color[];
    const staticAbilities = staticAbilitiesRaw.split(",").filter(Boolean);
    const imagePrintId =
        imagePrintIdRaw && imagePrintIdRaw.length > 0
            ? imagePrintIdRaw
            : undefined;
    // Rebuild any continuous static effects encoded in the id. Each closure is
    // reconstructed from a named factory (the closure can't ride the serialized
    // id) through the SAME table the server registered from
    // (`cards/tokenStaticEffects.ts`), so registration and post-round-trip
    // rehydration produce an identical def (CR 611). This used to be a
    // hand-written `kinds.includes("permanent-guard")` branch, which silently
    // decoded every OTHER effect shape as "no static effects" — Urza's Saga's
    // Construct arrived as a bare 0/0 and died to the CR 704.5f SBA.
    const staticEffects: StaticEffect[] = resolveTokenStaticEffects(
        (staticEffectsRaw ?? "").split(",").filter(Boolean)
    );
    // Rebuild activated abilities encoded in the id (issue #1191). These are
    // plain data (a token's `EffectTokenSpec.activatedAbilities` are DSL-only
    // — no closures), so unlike `staticEffects` above they round-trip through
    // JSON directly with no named-factory reconstruction step.
    const activatedAbilities: ActivatedAbility[] | undefined =
        activatedAbilitiesRaw && activatedAbilitiesRaw.length > 0
            ? (JSON.parse(
                  decodeURIComponent(activatedAbilitiesRaw)
              ) as ActivatedAbility[])
            : undefined;
    // Rebuild the token's back face encoded in the id (CR 712, issue #1210).
    // Plain data (no closures), so it round-trips through JSON directly like
    // `activatedAbilities` above.
    const backFace: ExpandedCardBackFace | undefined =
        backFaceRaw && backFaceRaw.length > 0
            ? (JSON.parse(
                  decodeURIComponent(backFaceRaw)
              ) as ExpandedCardBackFace)
            : undefined;
    // Rebuild which face `imagePrintId` renders (issue #1595). A plain string
    // literal, no JSON/URI-escaping needed — mirrors `imagePrintIdRaw` above.
    const imagePrintFace: CardImageFace | undefined =
        imagePrintFaceRaw === "back" ? "back" : undefined;
    // CR 306.5b (issue #2380) — starting loyalty for a planeswalker spec (a
    // synthesized flip-walker back face). A bare number, no JSON/URI escaping,
    // mirroring `powerRaw`/`toughnessRaw` above.
    const loyalty =
        loyaltyRaw === undefined || loyaltyRaw === ""
            ? undefined
            : Number(loyaltyRaw);
    // CR 702.122b (issue #1863) — a bare number, mirroring `loyaltyRaw`.
    const crewPowerBonus =
        crewPowerBonusRaw === undefined || crewPowerBonusRaw === ""
            ? undefined
            : Number(crewPowerBonusRaw);
    const saddlePowerBonus = saddlePowerBonusRaw
        ? Number(saddlePowerBonusRaw)
        : undefined;
    // Rebuild the token's triggered abilities encoded in the id (CR 707.2,
    // issue #2364; review of #2426). `matches` is a REQUIRED closure and can
    // never ride the id string as data — but when the encoded descriptor
    // carries `effects` (a DSL-authored `EffectTokenSpec.triggeredAbilities`
    // ability: `resolveTokenTriggeredAbilities` stamps `effects` onto the
    // built `TriggeredAbility`, JSON-pure by construction), this rebuilds a
    // REAL, FIRING ability through the SAME `resolveTokenTriggeredAbilities`
    // factory the live registration path uses — registration and a cold
    // decode can never disagree, same "one shared factory table" shape
    // `resolveTokenStaticEffects` already proves out for continuous effects.
    // A descriptor with no `effects` (a closure-bearing `TokenSpec.
    // triggeredAbilities` entry from the `resolve()` surface — nothing was
    // ever JSON-safe to encode) falls back to a SAFE, NEVER-FIRING
    // `matches: () => false` stub: structurally valid (no crash in a trigger
    // scan that reaches it), `oracleText`/`event` still survive for display,
    // but there is genuinely nothing here to rebuild a working ability from.
    // This decode path is a fallback for a registry MISS only — the common,
    // live-game path registers the REAL closures directly
    // (`createTokenPermanents`), never going through this reconstruction.
    const hasEncodedTriggers =
        triggeredAbilitiesRaw !== undefined && triggeredAbilitiesRaw.length > 0;
    const triggeredAbilities: TriggeredAbility[] | undefined =
        !hasEncodedTriggers
            ? undefined
            : (printedBackFaceTriggers(cardId) ??
              (
                  JSON.parse(decodeURIComponent(triggeredAbilitiesRaw)) as {
                      id: string;
                      oracleText: string;
                      event: GameEventType | GameEventType[];
                      effects?: EffectOp[];
                      targetRequirement?: TargetRequirement;
                  }[]
              ).map((d) => {
                  // `isTokenTriggeredEventKind` (not a hand-written `||`
                  // chain) so a new `TokenTriggeredEventKind` cannot silently
                  // skip the rebuild here and degrade to the never-firing stub
                  // on a cold decode (issue #2399).
                  if (
                      d.effects !== undefined &&
                      isTokenTriggeredEventKind(d.event)
                  ) {
                      const [rebuilt] = resolveTokenTriggeredAbilities([
                          {
                              id: d.id,
                              oracleText: d.oracleText,
                              event: d.event,
                              effects: d.effects,
                              ...(d.targetRequirement
                                  ? { targetRequirement: d.targetRequirement }
                                  : {}),
                          },
                      ]);
                      if (rebuilt) return rebuilt;
                  }
                  return {
                      id: d.id,
                      oracleText: d.oracleText,
                      event: d.event,
                      matches: () => false,
                  };
              }));
    // CR 202.1b — the cost the creating effect specified (see
    // `tokenDefinitionId`'s 18th segment), else none; colours ride the
    // colour indicator, never the cost (`tokenCostAndColors`).
    const manaCostRaw = parts[17];
    const costAndColors = tokenCostAndColors(
        colors,
        manaCostRaw
            ? (JSON.parse(decodeURIComponent(manaCostRaw)) as ManaCost)
            : undefined
    );
    // CR 715.2 (issue #8338) — a Saga back face's chapters (see
    // `tokenDefinitionId`). `expandDefinition` desugars them on this definition
    // as on any Saga, so a cold decode needs no printed card to recover them.
    const chaptersRaw = parts[18];
    const chapterAbilities: ChapterAbilityDefinition[] | undefined = chaptersRaw
        ? (JSON.parse(
              decodeURIComponent(chaptersRaw)
          ) as ChapterAbilityDefinition[])
        : undefined;
    // CR 614.1c (issue #9434) — the definition's own entry counters (see
    // `tokenDefinitionId`'s 20th segment).
    const copiableCountersRaw = parts[19];
    const copiableEntersWithCounters = copiableCountersRaw
        ? (JSON.parse(decodeURIComponent(copiableCountersRaw)) as NonNullable<
              TokenSpec["copiableEntersWithCounters"]
          >)
        : undefined;
    const def: ExpandedCardDefinition = {
        id: cardId,
        name,
        // Tokens are not printed objects, so they have no real rarity (CR 206);
        // a nominal "common" satisfies the required field.
        rarity: "common",
        ...costAndColors,
        types,
        ...(subtypes.length > 0 ? { subtypes } : {}),
        ...(supertypes.length > 0 ? { supertypes } : {}),
        power,
        toughness,
        ...(loyalty !== undefined && !Number.isNaN(loyalty) ? { loyalty } : {}),
        ...(crewPowerBonus !== undefined && !Number.isNaN(crewPowerBonus)
            ? { crewPowerBonus }
            : {}),
        ...(saddlePowerBonus !== undefined && !Number.isNaN(saddlePowerBonus)
            ? { saddlePowerBonus }
            : {}),
        ...(staticAbilities.length > 0 ? { staticAbilities } : {}),
        ...(imagePrintId ? { imagePrintId } : {}),
        ...(imagePrintFace ? { imagePrintFace } : {}),
        ...(staticEffects.length > 0 ? { staticEffects } : {}),
        ...(activatedAbilities && activatedAbilities.length > 0
            ? { activatedAbilities }
            : {}),
        ...(triggeredAbilities && triggeredAbilities.length > 0
            ? { triggeredAbilities }
            : {}),
        ...(chapterAbilities ? { chapterAbilities } : {}),
        ...tokenEnchantRequirement(tokenEnchantOfParts(parts)),
        ...(copiableEntersWithCounters
            ? { entersWith: { counters: copiableEntersWithCounters } }
            : {}),
        ...(backFace ? { backFace } : {}),
    };
    setRegistryEntry(cardId, def);
    return def;
}

/** Decode a content-derived token definition id back into the `TokenSpec`
 *  that mints it (CR 111.3) — the spec-shaped inverse of
 *  {@link tokenDefinitionId}, for a caller that must CREATE the token again
 *  (a scenario rebuilt from a lowered board) rather than only display it.
 *
 *  Characteristics come off the UNEXPANDED registry entry — the live
 *  registration's real closures when this process created the token, else the
 *  {@link maybeSynthesizeToken} decode — so a closure-built triggered ability
 *  survives exactly as far as the codec lets it. The fields a definition does
 *  not carry in spec form (colours, CR 611 static-effect KEYS, as-enters
 *  choices, a specified mana cost) are read off their own segments.
 *
 *  Returns undefined for a non-token id, and for one whose decoded spec does
 *  not re-encode to the SAME id: a token re-created from this spec is then the
 *  identical definition, never a near miss. */
export function tokenSpecFromDefinitionId(
    defId: string
): TokenSpec | undefined {
    if (!defId.startsWith("token:")) return undefined;
    // A malformed reference (a hand-typed scenario name) is "no such token",
    // never a JSON/URI decode crash.
    try {
        return decodeTokenSpec(defId);
    } catch {
        return undefined;
    }
}

/** The static effect keys a token id encodes (its 10th segment), the one
 *  codec read the decoder, `decodeTokenSpec` and the card preview share. */
export function tokenStaticEffectKeysOfId(defId: string): string[] {
    if (!defId.startsWith("token:")) return [];
    return (defId.slice("token:".length).split("|")[9] ?? "")
        .split(",")
        .filter(Boolean);
}

function decodeTokenSpec(defId: string): TokenSpec | undefined {
    // A token definition is registered with its triggers already rebuilt, so
    // the unexpanded entry is of the expanded type all the same.
    const def = resolveRaw(defId) as ExpandedCardDefinition | null;
    if (!def) return undefined;
    const parts = defId.slice("token:".length).split("|");
    const decodeJson = <T>(raw: string | undefined): T | undefined =>
        raw ? (JSON.parse(decodeURIComponent(raw)) as T) : undefined;
    const colors = (parts[6] ?? "").split("").filter(Boolean) as Color[];
    const staticEffectKeys = tokenStaticEffectKeysOfId(
        defId
    ) as TokenStaticEffectKey[];
    const asEnters = decodeJson<AsEntersChoice[]>(parts[15]);
    const manaCost = decodeJson<ManaCost>(parts[17]);
    const copiableEntersWithCounters = decodeJson<
        NonNullable<TokenSpec["copiableEntersWithCounters"]>
    >(parts[19]);
    const enchant = tokenEnchantOfParts(parts);
    const spec: TokenSpec = {
        name: def.name,
        types: def.types.slice(),
        ...(def.subtypes?.length ? { subtypes: def.subtypes.slice() } : {}),
        ...(def.supertypes?.length
            ? { supertypes: def.supertypes.slice() }
            : {}),
        ...(def.power !== undefined ? { power: def.power } : {}),
        ...(def.toughness !== undefined ? { toughness: def.toughness } : {}),
        ...(colors.length > 0 ? { colors } : {}),
        ...(def.staticAbilities?.length
            ? { staticAbilities: def.staticAbilities.slice() }
            : {}),
        ...(def.imagePrintId ? { imagePrintId: def.imagePrintId } : {}),
        ...(def.imagePrintFace ? { imagePrintFace: def.imagePrintFace } : {}),
        ...(staticEffectKeys.length > 0 ? { staticEffectKeys } : {}),
        ...(def.activatedAbilities?.length
            ? { activatedAbilities: def.activatedAbilities }
            : {}),
        ...(def.triggeredAbilities?.length
            ? { triggeredAbilities: def.triggeredAbilities }
            : {}),
        ...(def.backFace ? { backFace: def.backFace } : {}),
        ...(def.loyalty !== undefined ? { loyalty: def.loyalty } : {}),
        ...(def.crewPowerBonus !== undefined
            ? { crewPowerBonus: def.crewPowerBonus }
            : {}),
        ...(def.saddlePowerBonus !== undefined
            ? { saddlePowerBonus: def.saddlePowerBonus }
            : {}),
        ...(manaCost ? { manaCost } : {}),
        ...(def.chapterAbilities?.length
            ? { chapterAbilities: def.chapterAbilities }
            : {}),
        ...(asEnters?.length ? { entersWith: { asEnters } } : {}),
        ...(copiableEntersWithCounters?.length
            ? { copiableEntersWithCounters }
            : {}),
        ...(enchant.length > 0 ? { enchant } : {}),
    };
    return tokenDefinitionId(spec) === defId ? spec : undefined;
}

/** A token definition id with its art segment (index 8, `imagePrintId`)
 *  emptied: the token's SHAPE, shared by every producer of the same
 *  characteristics whatever token printing each pins. Equal to
 *  `tokenDefinitionId({ ...spec, imagePrintId: undefined })`. */
export function tokenShapeId(defId: string): string {
    const parts = defId.split("|");
    if (parts.length > 8) parts[8] = "";
    return parts.join("|");
}

/** Reads the mana cost off a `CardInstanceState`-shaped object — the SINGLE
 *  authority every mana-value and cost-derived-colour reader shares (the layer
 *  context's `getManaValue`, `CAST_RESTRICTION_CTX`, `ATTACK_RESTRICTION_CTX`,
 *  `getEffectiveColors`).
 *
 *  Resolution order:
 *    1. `manaCostOverride` — an instance-level override (CR 707.2's "except it
 *       has no mana cost", Eternalize/Embalm tokens: `{}` → mana value 0). It
 *       outranks everything: a copy presents the COPIED card's definition, so
 *       nothing below could express the exception.
 *    2. the cost embedded on `instance.card` — production stores only `{id}`
 *       there, but legacy test fixtures inline the cost, so this keeps working.
 *    3. the registry definition for `instance.card.id`. */
export function getInstanceManaCost(instance: {
    card: Record<string, unknown>;
    manaCostOverride?: ManaCost;
}): ManaCost | undefined {
    if (instance.manaCostOverride) return instance.manaCostOverride;
    const embedded = (instance.card as { manaCost?: ManaCost }).manaCost;
    if (embedded) return embedded;
    const id = (instance.card as { id?: string }).id;
    return id ? (tryGetDefinition(id)?.manaCost ?? undefined) : undefined;
}

/** True when `cardId` is the synthesized definition a NONMODAL back face
 *  presents (CR 712.2) — the id half of `registerBackFaceDefinition`
 *  (`gre/transform.ts`). Asks the Definition Index first, then scans the
 *  printed definitions the map holds that the index does not cover (a test's
 *  registration), mirroring {@link printedBackFaceTriggers}. */
function isNonmodalBackFaceDefinitionId(cardId: string): boolean {
    // Every synthesized back-face id is a token id (the content-derived codec).
    if (!cardId.startsWith("token:")) return false;
    if (printedBackFaceOwner?.(cardId) !== undefined) return true;
    // oxlint-disable-next-line tolaria/no-for-of -- a Map/Set with an early exit, which forEach cannot take (issue #10126)
    for (const [id, def] of registry) {
        const backFace = expandedBackFaceOf(def);
        if (id !== def.id || !backFace || !isTokenCodecBackFace(backFace)) {
            continue;
        }
        if (tokenDefinitionId(backFaceAsTokenSpec(backFace)) === cardId) {
            return true;
        }
    }
    return false;
}

/** The mana cost a BATTLEFIELD permanent's MANA VALUE is computed from
 *  (CR 202.3) — the single authority for every mana-value reader of a
 *  permanent; {@link getInstanceManaCost} stays the reader for the cost
 *  itself (cast, colour, pips).
 *
 *  Differs from it in the two nonmodal double-faced cases, where the engine's
 *  synthetic back-face definition carries a one-pip-per-colour rendering
 *  artefact instead of a cost:
 *    - CR 712.6d: a transformed NONMODAL double-faced permanent has its mana
 *      value calculated from the mana cost of its FRONT face
 *      (`transformedFrom`). A modal back face keeps its own cost (CR 712.6e).
 *    - CR 202.3b: a permanent copying the back face of a nonmodal
 *      double-faced card has mana value 0 (no mana cost, CR 202.3a).
 *  `manaCostOverride` still outranks both (CR 707.2 "except it has no mana
 *  cost"). */
export function getPermanentManaValueCost(instance: {
    card: Record<string, unknown>;
    manaCostOverride?: ManaCost;
    transformed?: boolean;
    transformedFrom?: string;
    copiedFrom?: string;
    meldedFrom?: readonly { cardId: string }[];
}): ManaCost | undefined {
    if (instance.manaCostOverride) return instance.manaCostOverride;
    // A copy effect is layer 1 (CR 613.1a) and replaces the transformed
    // face's copiable values, so it is asked BEFORE the transform marker,
    // which `applyCopy` leaves standing (CR 202.3b's Insectile Aberration).
    if (instance.copiedFrom !== undefined) {
        const id = (instance.card as { id?: string }).id;
        if (id && isNonmodalBackFaceDefinitionId(id)) return {};
        // CR 713.5c — "If a permanent is copying a melded permanent, the
        // mana value of the copy is 0" needs no branch: the meld twin it
        // copies carries no mana cost (`meldResultTwinDefinition`), and the
        // summed cost below is read off `meldedFrom`, which no copy takes.
    } else if (instance.meldedFrom !== undefined) {
        // CR 713.5c — a melded permanent's mana value is the SUM of its
        // front faces' mana values.
        return meldedManaValueCost(
            instance.meldedFrom.map(
                (front) => tryGetDefinition(front.cardId)?.manaCost
            )
        );
    } else if (instance.transformed && instance.transformedFrom) {
        const front = tryGetDefinition(instance.transformedFrom);
        if (front && !isModalDoubleFaced(front)) return front.manaCost;
    }
    return getInstanceManaCost(instance);
}

/** Reads the AI valuation override off a `CardInstanceState`-shaped object
 *  (ADR 0018). Production stores only `{id}` in `instance.card` and relies on
 *  the registry's `aiValue`; legacy test fixtures may inline it on the same
 *  field. Tries embedded first so fixtures keep working, then falls back to the
 *  registry. Returns undefined when the card has no override. */
export function getInstanceAiValue(instance: {
    card: Record<string, unknown>;
}): AiValueOverride | undefined {
    const embedded = (instance.card as { aiValue?: AiValueOverride }).aiValue;
    if (embedded !== undefined) return embedded;
    const id = (instance.card as { id?: string }).id;
    return id ? (tryGetDefinition(id)?.aiValue ?? undefined) : undefined;
}

/** Reads the AI combat hint off a `CardInstanceState`-shaped object (ADR 0021,
 *  issue #229). Production stores only `{id}` in `instance.card` and relies on
 *  the registry; test fixtures may inline it on the same field. Tries embedded
 *  first so fixtures keep working, then falls back to the registry. Returns
 *  undefined when the card declares no combat hint. */
export function getInstanceAiCombatHint(instance: {
    card: Record<string, unknown>;
}): AiCombatHint | undefined {
    const embedded = (instance.card as { aiCombatHint?: AiCombatHint })
        .aiCombatHint;
    if (embedded !== undefined) return embedded;
    const id = (instance.card as { id?: string }).id;
    return id ? (tryGetDefinition(id)?.aiCombatHint ?? undefined) : undefined;
}
