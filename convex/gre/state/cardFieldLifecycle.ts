/**
 * Card Field Lifecycle — ONE exhaustive row per optional `CardInstanceState`
 * key (issue #4453, PRD #4447).
 *
 * A new optional field on a card instance costs the type member and one row
 * here. The row drives:
 *
 *  - the WIRE: `compactCard` / `expandCard` (`gre/serialize.ts`) loop over
 *    this table in key order — TABLE ORDER IS WIRE KEY ORDER, proven
 *    byte-identical against a fixture stored before the table existed
 *    (`__tests__/cardFieldLifecycle.test.ts`);
 *  - the persisted-key census: every key here is written by `compactCard`
 *    unless its codec is `transient` — the former hand-kept
 *    `CARD_PERSISTED_OPTIONAL_KEYS` list and its compile-time guard;
 *  - the three reset ladders — the cleanup step's per-turn clear
 *    (`finalizeCleanup`, `gre/phases.ts`), the battlefield-exit / re-entry
 *    clean (`resetBattlefieldTransientState`, `gre/state.ts`, CR 400.7) and
 *    the stack-exit clean (`resetStackTransientState`, `gre/state.ts`) —
 *    each of which deletes the keys listing its scope in `reset` AFTER its
 *    hand-kept steps have run;
 *  - the graveyard/exile departure (`removePermanentTo`, issue #8730), which
 *    keeps the old object's history and deletes only the `departure` subset:
 *    the characteristics.
 *
 * Exhaustive by construction: the `satisfies` clause below is a mapped type
 * over the optional keys, so a field added to `CardInstanceState` without a
 * row (or a row naming no field) reds `check:ts`.
 *
 * `codec` — how the wire carries the field:
 *  - `flag`      boolean; written as the literal `true` when truthy, read back
 *                as `true`;
 *  - `scalar`    written and read back when TRUTHY (a `0` is dropped — every
 *                such number means "none" at zero);
 *  - `defined`   written and read back when `!== undefined` (`0` and `{}`
 *                survive: a turn number, a `{}` mana-cost override);
 *  - `list`      array; written when `length > 0`, read back when present;
 *  - `record`    object; written when it has at least one key, read back
 *                when present;
 *  - `custom`    a hand-written pair in `gre/serialize.ts`
 *                (`CARD_FIELD_CUSTOM_CODECS`, exhaustive over the `custom`
 *                rows) — a definition diff, a legacy-shape coercion, a
 *                conditional restore;
 *  - `transient` never written, never read (none today; a future entry owes a
 *                one-line reason on its row).
 *
 * `reset` — the boundaries that CLEAR the field, out of the three ladders
 * above; `[]` = the field survives all three (it is ended elsewhere: by its
 * own mechanic, or by the departure-side `removePermanentTo`). A bare scope
 * puts the key in that ladder's generic `delete` loop; a `custom:<scope>`
 * entry documents a clear that ladder performs by hand (a revert helper
 * restoring a printed characteristic first, a conditional sweep) and is NOT
 * looped. The reset-scope test asserts a bare scope clears and an absent
 * scope survives; a `custom:` scope asserts nothing.
 *
 * No `CR` prose is repeated per row: the rule that justifies each clear
 * stays on the ladder that used to spell it out (`git log -S<field>` finds
 * it), and the wire justification stays on the type member.
 */
import type { CardInstanceState } from "./declarations";

/** The optional keys of `CardInstanceState` — the table's domain. */
export type OptionalCardInstanceKey = {
    [K in keyof CardInstanceState]-?: object extends Pick<CardInstanceState, K>
        ? K
        : never;
}[keyof CardInstanceState];

export type CardFieldCodec =
    | "flag"
    | "scalar"
    | "defined"
    | "list"
    | "record"
    | "custom"
    | "transient";

/** `departure` — the CHARACTERISTIC-bearing subset of `zone-change` (issue
 *  #8730): ledgers and derived outputs of layers 3-6 that the card in ANY new
 *  zone must not show (CR 400.7). The hand/library departure clears it with the
 *  rest of `zone-change`; the graveyard/exile departure, which keeps the
 *  instance's history as last known information, clears ONLY this scope
 *  (`removePermanentTo`, `gre/state.ts`). Every `departure` row is also a
 *  `zone-change` row, and every `zone-change` row that is not `departure` is
 *  named, with its reason, in `cardFieldLifecycle.test.ts` — a new field
 *  cannot reach the graveyard branch undecided. */
export type CardFieldResetScope =
    | "turn"
    | "zone-change"
    | "departure"
    | "stack";

export type CardFieldReset =
    | CardFieldResetScope
    | `custom:${CardFieldResetScope}`;

export type CardFieldLifecycleRow = {
    readonly codec: CardFieldCodec;
    readonly reset: readonly CardFieldReset[];
};

const NONE = [] as const;
const ZONE = ["zone-change"] as const;
const STACK = ["stack"] as const;
const TURN_ZONE = ["turn", "zone-change"] as const;
const ZONE_STACK = ["zone-change", "stack"] as const;
const DEPART = ["zone-change", "departure"] as const;

// prettier-ignore
export const CARD_FIELD_LIFECYCLE = {
    // Definition diff: written only when it differs from the printed value;
    // read back through the `"power" in compact` fallback. Restored by hand
    // by `revertAnimation` / `revertBestow` / the adventure and split reverts.
    power:                      { codec: "custom",  reset: ["custom:zone-change", "custom:stack"] },
    toughness:                  { codec: "custom",  reset: ["custom:zone-change", "custom:stack"] },
    isToken:                    { codec: "flag",    reset: NONE },
    // Cleared at the untap step for the active player (`gre/phases.ts`).
    isSummoningSick:            { codec: "flag",    reset: ["custom:turn", "zone-change"] },
    enteredOnTurn:              { codec: "defined", reset: ZONE },
    // Re-armed by `armEchoOnArrival` on every arrival, after the reset.
    echoPending:                { codec: "flag",    reset: ZONE },
    isAttacking:                { codec: "flag",    reset: ZONE },
    isBlocking:                 { codec: "flag",    reset: ZONE },
    hasAttackedThisTurn:        { codec: "flag",    reset: TURN_ZONE },
    hasBlockedThisTurn:         { codec: "flag",    reset: TURN_ZONE },
    // Rolled forward from `hasAttackedThisTurn` at cleanup, once per turn.
    attackedDuringLastTurn:     { codec: "flag",    reset: ["custom:turn", "zone-change"] },
    dealtDamageToOpponentThisTurn: { codec: "flag", reset: TURN_ZONE },
    // Re-stamped at every untap step.
    startedTurnUntapped:        { codec: "flag",    reset: ["custom:turn", "zone-change"] },
    chosenModeId:               { codec: "scalar",  reset: STACK },
    chosenName:                 { codec: "scalar",  reset: ZONE },
    manaCommitted:              { codec: "flag",    reset: ZONE },
    tapTriggerCommitted:        { codec: "flag",    reset: ZONE },
    damageMarked:               { codec: "scalar",  reset: TURN_ZONE },
    classLevel:                 { codec: "scalar",  reset: ZONE },
    monstrous:                  { codec: "flag",    reset: ZONE },
    saddled:                    { codec: "flag",    reset: TURN_ZONE },
    solved:                     { codec: "flag",    reset: ZONE },
    // Legacy shape on expand (`loyaltyActivatedThisTurn`, issue #3339);
    // cleared at turn start, not at cleanup.
    loyaltyActivationsThisTurn: { codec: "custom",  reset: ["custom:turn"] },
    dealtDeathtouchDamage:      { codec: "flag",    reset: TURN_ZONE },
    regenerationShields:        { codec: "scalar",  reset: TURN_ZONE },
    chosenMana:                 { codec: "scalar",  reset: ZONE },
    chosenManaGrant:            { codec: "scalar",  reset: ZONE },
    manaCounterRemoval:         { codec: "scalar",  reset: ZONE },
    lifePaidThisTap:            { codec: "scalar",  reset: ZONE },
    manaPaidThisTap:            { codec: "scalar",  reset: ZONE },
    // Survives a zone change today, like the two `ThisTurn` flags above that
    // clear only at cleanup: parity with the hand-written ladder (issue
    // #4453; `docs/findings/4453-three-battlefield-fields-survive-zone-change.md`).
    tapBonusMana:               { codec: "scalar",  reset: NONE },
    grantedActivatedAbilities:  { codec: "list",    reset: DEPART },
    // Legacy shape on expand: bare source-id strings coerce to `seq: 0`.
    abilitiesSuppressedBy:      { codec: "custom",  reset: DEPART },
    grantedTriggeredAbilities:  { codec: "list",    reset: DEPART },
    grantedAttackRequirements:  { codec: "list",    reset: DEPART },
    // KEPT across a zone change, re-seated to the reset multiset (PRD #2064
    // S6b-part-2) by `resetLayer6ToBase` on EVERY departure: `[]` is a
    // meaningful base, hence `scalar` (presence).
    baseStaticAbilities:        { codec: "custom",  reset: ["custom:zone-change", "custom:departure"] },
    abilityLossHolds:           { codec: "list",    reset: DEPART },
    baseControllerId:           { codec: "custom",  reset: ZONE },
    // Read by `revertTypeProvenance` / `revertTypeLine`, which restore the
    // printed line from them; kept in graveyard/exile, where they equal it.
    baseTypes:                  { codec: "custom",  reset: ZONE },
    baseSubtypes:               { codec: "custom",  reset: ZONE },
    textChangeHolds:            { codec: "list",    reset: DEPART },
    typeLineHolds:              { codec: "list",    reset: DEPART },
    subtypeAddHolds:            { codec: "list",    reset: DEPART },
    supertypeHolds:             { codec: "list",    reset: DEPART },
    damagedBySources:           { codec: "list",    reset: TURN_ZONE },
    damagedPermanentsThisGame:  { codec: "list",    reset: ZONE },
    // Ended by the departure side (`removePermanentTo`) and by `revertBestow`.
    attachedTo:                 { codec: "scalar",  reset: ["custom:zone-change", "custom:stack"] },
    controlChanges:             { codec: "list",    reset: ZONE },
    // Reverted (mutations undone) by `revertAnimation` before anything else.
    animation:                  { codec: "scalar",  reset: ["custom:zone-change", "custom:departure"] },
    // Reverted by `revertTypeLine`, which restores the subtypes first.
    temporarySubtypeChange:     { codec: "scalar",  reset: ["custom:zone-change"] },
    indefiniteSubtypeSet:       { codec: "scalar",  reset: ["custom:zone-change"] },
    enterAttackingTarget:       { codec: "scalar",  reset: NONE },
    // Consumed by the entry's `applyEntersWithCounters`; carried across the
    // entry reset by `stagedEntryAnswers`, like every other as-enters answer.
    acceptedEntryCounters:      { codec: "record",  reset: ZONE },
    declinedEntryKeywords:      { codec: "list",    reset: ZONE },
    entersAsTypeLine:           { codec: "scalar",  reset: NONE },
    entryAdditions:             { codec: "scalar",  reset: NONE },
    temporaryColorOverrides:    { codec: "list",    reset: DEPART },
    sourceTappedPTMods:         { codec: "list",    reset: DEPART },
    untapLockedBy:              { codec: "list",    reset: ZONE },
    // Consumed at the untap step it skips.
    skipNextUntap:              { codec: "flag",    reset: ["custom:turn", "zone-change"] },
    // Consumed (deleted) by the untap step it names; a zone change is a new object.
    returnToHandAtUntapOf:      { codec: "scalar",  reset: ZONE },
    // Cleared when the permanent untaps (untap step or otherwise).
    exertedThisTap:             { codec: "flag",    reset: ["custom:turn", "zone-change"] },
    exhaustedThisTap:           { codec: "scalar",  reset: ["custom:turn", "zone-change"] },
    canAttackDespiteDefenderThisTurn: { codec: "flag", reset: TURN_ZONE },
    counters:                   { codec: "record",  reset: ZONE },
    countersAtLeave:            { codec: "record",  reset: ZONE },
    keywordsAtLeave:            { codec: "list",    reset: ZONE },
    abilitiesAtLeave:           { codec: "record",  reset: ZONE },
    capturedBindings:           { codec: "record",  reset: NONE },
    worldSeq:                   { codec: "defined", reset: NONE },
    staticSeq:                  { codec: "defined", reset: ZONE },
    // Also cleared by hand at every graveyard departure (`noteGraveyardDeparture`).
    zoneStaticSeq:              { codec: "defined", reset: ZONE },
    exhaustedAbilities:         { codec: "list",    reset: ZONE },
    // Both tallies clear at turn START (`gre/phases.ts`), not at cleanup.
    activationsThisTurn:        { codec: "record",  reset: ["custom:turn", "zone-change"] },
    triggersThisTurn:           { codec: "record",  reset: ["custom:turn", "zone-change"] },
    actionsTakenThisTurn:       { codec: "list",    reset: ["custom:turn", "zone-change"] },
    manaAddedByAbilitiesThisTurn: { codec: "list",  reset: ["custom:turn", "zone-change"] },
    colorOverride:              { codec: "list",    reset: DEPART },
    colorOverrideSeq:           { codec: "defined", reset: DEPART },
    grantedColors:              { codec: "list",    reset: DEPART },
    colorSet:                   { codec: "scalar",  reset: DEPART },
    grantedSupertypes:          { codec: "list",    reset: DEPART },
    removedSupertypes:          { codec: "list",    reset: DEPART },
    copyExcept:                 { codec: "scalar",  reset: NONE },
    copiedFrom:                 { codec: "scalar",  reset: NONE },
    copyOptions:                { codec: "scalar",  reset: NONE },
    // Withdrawn (identity restored) by `withdrawFullText` before every
    // identity swap and on the way off the battlefield (`revertCopy`).
    fullTextAnchor:             { codec: "scalar",  reset: NONE },
    timedCopyEffects:           { codec: "scalar",  reset: NONE },
    // `{}` IS the override (Eternalize / Embalm), so presence, not truthiness.
    manaCostOverride:           { codec: "defined", reset: NONE },
    imagePrintId:               { codec: "scalar",  reset: NONE },
    preCopyImagePrintId:        { codec: "scalar",  reset: NONE },
    sourcePrintId:              { codec: "scalar",  reset: NONE },
    exileOnDeath:               { codec: "flag",    reset: TURN_ZONE },
    damageLockThisTurn:         { codec: "flag",    reset: TURN_ZONE },
    exileOnLeave:               { codec: "flag",    reset: ZONE },
    cantBeRegeneratedThisTurn:  { codec: "flag",    reset: TURN_ZONE },
    mustAttackThisTurn:         { codec: "flag",    reset: TURN_ZONE },
    canBlockAdditional:         { codec: "defined", reset: TURN_ZONE },
    mustBlockAllThisTurn:       { codec: "flag",    reset: TURN_ZONE },
    mustBlockAttackersThisTurn: { codec: "list",    reset: TURN_ZONE },
    mustBlockAttackersThisCombat: { codec: "list",  reset: TURN_ZONE },
    cantBlockThisTurn:          { codec: "flag",    reset: TURN_ZONE },
    cantAttackThisTurn:         { codec: "flag",    reset: TURN_ZONE },
    cantBeBlockedThisTurn:      { codec: "flag",    reset: TURN_ZONE },
    cantBeBlockedBySubtypesThisTurn: { codec: "list", reset: TURN_ZONE },
    cantBeBlockedExceptByThisTurn: { codec: "list", reset: TURN_ZONE },
    chosenPlayerId:             { codec: "scalar",  reset: ZONE },
    chosenSubtypes:             { codec: "list",    reset: ZONE },
    pileLabel:                  { codec: "scalar",  reset: NONE },
    faceDown:                   { codec: "flag",    reset: NONE },
    // A retired producer is dropped on expand together with `knownTo`
    // (issue #3001).
    faceDownBy:                 { codec: "custom",  reset: NONE },
    faceDownOf:                 { codec: "scalar",  reset: NONE },
    // Identity reverted by `revertAdventureIdentity` / `revertSplitIdentity`
    // on stack exit — the printed card comes back with them.
    adventureOf:                { codec: "scalar",  reset: ["custom:stack"] },
    splitHalfOf:                { codec: "scalar",  reset: ["custom:stack"] },
    transformed:                { codec: "flag",    reset: NONE },
    transformedFrom:            { codec: "scalar",  reset: NONE },
    // Ended by the departure-side split in `removePermanentTo` (CR 713.8).
    meldedFrom:                 { codec: "list",    reset: NONE },
    // Also cleared by `moveCard` as either card leaves its zone (CR 400.7).
    meldGroupId:                { codec: "scalar",  reset: ZONE_STACK },
    createdBy:                  { codec: "scalar",  reset: NONE },
    linkedTokenId:              { codec: "scalar",  reset: ZONE },
    knownTo:                    { codec: "custom",  reset: NONE },
    // Also ended by `moveCard` and `clearKnowledge`; library cards persist it
    // in their `compactLibrary` tuple.
    libraryPositionKnownTo:     { codec: "list",    reset: ZONE_STACK },
    notedMana:                  { codec: "scalar",  reset: ZONE },
    // The impulse permission window: the whole family expires TOGETHER at
    // cleanup, conditionally on the turn it names (`gre/phases.ts`).
    castableFromExileBy:        { codec: "scalar",  reset: ["custom:turn"] },
    castableFromExileUntilOwnTurn: { codec: "defined", reset: ["custom:turn"] },
    // Same family, revoked as the grantee's upkeep begins instead.
    castableFromExileUntilOwnUpkeep: { codec: "defined", reset: ["custom:turn"] },
    castableFromExileUntilTurn: { codec: "defined", reset: ["custom:turn"] },
    castableFromExileFromTurn:  { codec: "defined", reset: ["custom:turn"] },
    castableFromExileFromOwnTurn: { codec: "defined", reset: ["custom:turn"] },
    plottedOnTurn:              { codec: "defined", reset: NONE },
    foretold:                   { codec: "flag",    reset: ZONE_STACK },
    foretoldOnTurn:             { codec: "defined", reset: NONE },
    castDeclinedExileRoute:     { codec: "flag",    reset: NONE },
    castUnderGraveyardPermission: { codec: "flag",  reset: NONE },
    grantedForetellCost:        { codec: "defined", reset: NONE },
    warpExiledOnTurn:           { codec: "defined", reset: NONE },
    warped:                     { codec: "flag",    reset: ZONE_STACK },
    impended:                   { codec: "flag",    reset: ZONE_STACK },
    transformedAtDelayedSeq:    { codec: "defined", reset: ZONE },
    transformCount:             { codec: "defined", reset: ZONE },
    castFromExileNotAsAdventure: { codec: "flag",   reset: ["custom:turn"] },
    prepared:                   { codec: "flag",    reset: ZONE },
    // Consumed at the cast (`onPreparedCopyCast`); the stack ladder is the
    // backstop for a copy that never reached it.
    preparedCopyOf:             { codec: "scalar",  reset: STACK },
    castFromExileWithoutPayingManaCost: { codec: "flag", reset: ["custom:turn"] },
    castableFromExileIncludesLand: { codec: "flag", reset: ["custom:turn"] },
    castFromExileManaSubstitution: { codec: "scalar", reset: ["custom:turn"] },
    castFromExileCostIncrease:  { codec: "scalar",  reset: ["custom:turn"] },
    castFromExileAlternativeCost: { codec: "scalar", reset: ["custom:turn"] },
    castableFromExileCondition: { codec: "scalar",  reset: ["custom:turn"] },
    exiledBySourceId:           { codec: "scalar",  reset: ZONE },
    encodedOn:                  { codec: "defined", reset: ZONE },
    // Rides the cast copy on the stack (it was cast); cleared at entry or here.
    castCopyOfCard:             { codec: "flag",    reset: STACK },
    // The graveyard twin of the exile window (issue #1344).
    castableFromGraveyardBy:    { codec: "scalar",  reset: ["custom:turn"] },
    castableFromGraveyardUntilTurn: { codec: "defined", reset: ["custom:turn"] },
    castableFromGraveyardIncludesLand: { codec: "flag", reset: ["custom:turn"] },
    castFromGraveyardExilesOnResolve: { codec: "flag", reset: NONE },
    // Consumed by the permanent's entry; a spell leaving the stack any other
    // way drops them (issue #1239).
    entryGrantRiders:           { codec: "list",    reset: ZONE_STACK },
    entryCounterRiders:         { codec: "list",    reset: ZONE_STACK },
    castFromGraveyardWithoutPayingManaCost: { codec: "flag", reset: ["custom:turn"] },
    // Issue #4931: stamped as the spell lands in the graveyard, ended on recast.
    castSpellInGraveyard:       { codec: "flag",    reset: STACK },
    // CR 701.54a — also ended by a new Ring-bearer or a control change.
    ringBearerOf:               { codec: "scalar",  reset: ZONE },
    // Issue #7209: `noteGraveyardArrival` stamps it, `noteGraveyardDeparture`
    // ends it, `advanceTurn` (`gre/phases.ts`) sweeps every graveyard.
    // `true` or `"battlefield"` (the origin), so a truthy scalar.
    putIntoGraveyardThisTurn:   { codec: "scalar",  reset: ["custom:turn"] },
    // Ended by `noteGraveyardDeparture`; a turn stamp, so no ladder clears it.
    discardedOnTurn:            { codec: "defined", reset: NONE },
    // Swept off every graveyard card at cleanup (`gre/phases.ts`).
    grantedFlashback:           { codec: "scalar",  reset: ["custom:turn"] },
    // `clearGrantedEnchantRestriction` on re-entry; `revertBestow` on both.
    grantedEnchantRestriction:  { codec: "scalar",  reset: ["custom:zone-change", "custom:stack"] },
    escaped:                    { codec: "flag",    reset: ZONE_STACK },
    madnessExiled:              { codec: "flag",    reset: NONE },
    madnessTriggerPending:      { codec: "flag",    reset: NONE },
    reboundExiled:              { codec: "flag",    reset: NONE },
    evoked:                     { codec: "flag",    reset: ZONE_STACK },
    dashed:                     { codec: "flag",    reset: ZONE_STACK },
    // Expand re-clears power/toughness (an Aura has none, CR 208.3);
    // `revertBestow` restores the printed line on both exits.
    bestowed:                   { codec: "custom",  reset: ["custom:zone-change", "custom:stack"] },
    overloaded:                 { codec: "flag",    reset: ZONE_STACK },
    castOffSorceryTiming:       { codec: "flag",    reset: ZONE_STACK },
    notedManaSpentOnCast:       { codec: "record",  reset: ZONE_STACK },
    wasKicked:                  { codec: "flag",    reset: ZONE },
    kickerPayments:             { codec: "record",  reset: ZONE_STACK },
    unkickedCostPayments:       { codec: "record",  reset: ZONE_STACK },
    chosenXOnCast:              { codec: "defined", reset: ZONE },
} as const satisfies { readonly [K in OptionalCardInstanceKey]: CardFieldLifecycleRow };

/** The table's keys, in wire order. */
export const CARD_FIELD_KEYS = Object.keys(
    CARD_FIELD_LIFECYCLE
) as readonly OptionalCardInstanceKey[];

/** The keys whose `codec` is `custom` — the domain of
 *  `CARD_FIELD_CUSTOM_CODECS` in `gre/serialize.ts`. */
export type CustomCardFieldKey = {
    [K in OptionalCardInstanceKey]: (typeof CARD_FIELD_LIFECYCLE)[K]["codec"] extends "custom"
        ? K
        : never;
}[OptionalCardInstanceKey];

const RESET_KEYS: {
    readonly [S in CardFieldResetScope]: readonly OptionalCardInstanceKey[];
} = {
    turn: CARD_FIELD_KEYS.filter((key) =>
        (CARD_FIELD_LIFECYCLE[key].reset as readonly CardFieldReset[]).includes(
            "turn"
        )
    ),
    "zone-change": CARD_FIELD_KEYS.filter((key) =>
        (CARD_FIELD_LIFECYCLE[key].reset as readonly CardFieldReset[]).includes(
            "zone-change"
        )
    ),
    departure: CARD_FIELD_KEYS.filter((key) =>
        (CARD_FIELD_LIFECYCLE[key].reset as readonly CardFieldReset[]).includes(
            "departure"
        )
    ),
    stack: CARD_FIELD_KEYS.filter((key) =>
        (CARD_FIELD_LIFECYCLE[key].reset as readonly CardFieldReset[]).includes(
            "stack"
        )
    ),
};

/** Delete every key declared `reset: [scope]` from `card` — the generic half
 *  of a reset ladder, run AFTER the ladder's hand-kept steps (a revert helper
 *  may still need to read a field this loop removes). */
export function clearCardFieldsAt(
    card: CardInstanceState,
    scope: CardFieldResetScope
): void {
    const keyList = RESET_KEYS[scope];
    for (let i = 0; i < keyList.length; i++) {
        const key = keyList[i];
        delete card[key];
    }
}
