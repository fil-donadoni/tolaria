import { v, type Infer } from "convex/values";
import type { ManaRestriction } from "./gre/types";
import type {
    AnimateSpec,
    AnimateSpecWithPT,
    CardSupertype,
    CardType,
    Color,
    CopyExcept,
    CostReductionAmount,
    DelayedTriggerTiming,
    EffectOp,
    GraveyardPlayPermission,
    ManaPersistence,
    ManaSubstitutionBreadth,
    TargetRequirement,
    TextChange,
} from "./cards/types";
import {
    colors as ALL_COLORS,
    CARD_SUPERTYPES,
    CARD_TYPES,
    PERMANENT_TYPES,
} from "./cards/types";
import type {
    CardInstanceState,
    Duration,
    ExtraPhase,
    GameState,
    PlayerPreferences,
    PlayerRestrictionDuration,
    PlayerRestrictionKind,
} from "./gre/state";
import type { PermanentFilter, SpellFilter } from "./cards/filters";
import type { TriggerHead } from "./cards/compiledTriggers";
import { sanitizeSkipPrefs, type PhaseSkipPrefs } from "./phaseStopPrefs";
import type { CastModeMarkers } from "./gre/castCommit";
import type {
    ContinuousEffectInlinePayload,
    ContinuousEffectKeywordParameter,
    ContinuousEffectSlot,
} from "./gre/continuousEffects";
import { MANA_COLORS } from "./gre/manaColors";
import { SPLIT_HALF_SIDES } from "./cards/splitCard";

// Debug scenario spec (issue #769, ADR 0044). The *argument* to the existing,
// unchanged `debugSetupScenario` builder (`convex/game.ts`) — the card
// placements plus global setup — relocated out of the `PRESET_SCENARIOS` code
// literal into the `debugScenarios` Convex table. The shape mirrors
// `debugSetupScenario`'s `args` minus `gameId`; keep the two in lock-step.
//
// The table column itself is stored as `v.any()` so the LOAD path is TOLERANT
// (ADR 0044 "tolerant builder"): a row written under today's shape must still
// load after a future field is added or removed — unknown fields are ignored
// and missing ones defaulted at load, never rejected. This validator is used
// only on the WRITE path (`saveDebugScenario`), where we control the shape and
// want well-formed rows.

/** CR 208.2 / 611.1 / 611.2a (issue #3459) — the animate CALL a battlefield
 *  entry was animated by, in the vocabulary of the engine's own `AnimateSpec`
 *  (`convex/cards/types.ts`): base power and toughness, the creature subtype and
 *  the extra card types added, the keyword abilities granted with them, the
 *  colours the permanent becomes, and the phase boundary it all ends at.
 *
 *  The spec carries the CALL, never the resulting STATE: `buildStateFromScenario`
 *  re-executes the engine's animate primitive with it, so the rebuilt permanent
 *  gets a real animation record, a real layer-6 grant, a real layer-5 colour
 *  override and a real expiry. Lowering the outcome instead would produce a
 *  permanent animated FOREVER, which is a different board from the one captured
 *  the moment the turn ends.
 *
 *  `duration` OMITTED means INDEFINITE (CR 611.2a — "if no duration is
 *  stated, it lasts until the end of the game"; earthbend states no
 *  duration), not "until end of turn": the two are different boards and only the
 *  absence can say which. Battlefield only — an animation does not survive the
 *  permanent leaving play (CR 400.7). */
export const scenarioAnimationValidator = v.object({
    power: v.number(),
    toughness: v.number(),
    subtype: v.optional(v.string()),
    // The `CardType` union, member for member, rather than `v.string()`. That is
    // load-bearing in BOTH directions: the inferred type has to assign to
    // `AnimateSpec.additionalTypes` (so a `ScenarioCard` reaches the animate
    // primitive uncast) and `AnimateSpec` has to assign back to it (the
    // `debugSetupScenario` args are a lock-step copy of this validator), so a
    // member added to the engine's union reds `tsc` at every call site instead
    // of silently widening. The LOAD path narrows further, to CR 300.1's
    // permanent types — see `normalizeAnimation`.
    additionalTypes: v.optional(
        v.array(
            v.union(
                v.literal("Creature"),
                v.literal("Planeswalker"),
                v.literal("Instant"),
                v.literal("Sorcery"),
                v.literal("Artifact"),
                v.literal("Enchantment"),
                v.literal("Land"),
                v.literal("Battle"),
                v.literal("Kindred")
            )
        )
    ),
    grantedAbilities: v.optional(v.array(v.string())),
    // CR 105.1 / 105.2 — the `Color` union, named for the same reason.
    colors: v.optional(
        v.array(
            v.union(
                v.literal("W"),
                v.literal("U"),
                v.literal("B"),
                v.literal("R"),
                v.literal("G"),
                v.literal("C")
            )
        )
    ),
    duration: v.optional(
        v.object({
            phase: v.union(
                v.literal("end-of-turn"),
                v.literal("end-of-combat"),
                v.literal("upkeep"),
                v.literal("untap")
            ),
            skip: v.optional(v.number()),
            player: v.optional(
                v.union(v.literal("controller"), v.literal("opponent"))
            ),
        })
    ),
});

/** CR 707.9b — the "except" clause a copy effect left on a copy: the engine's
 *  own `CopyExcept` stamp, member for member, the FINAL copiable values the
 *  clause produced (Reflection of Kiki-Jiki's "except it has haste",
 *  Eternalize's "4/4 black Zombie with no mana cost"). Unions are spelled out
 *  for the reason `scenarioAnimationValidator` gives: the inferred type must
 *  assign to `CopyExcept` both ways, so a member added to the engine reds
 *  `tsc` here. Battlefield only, and only beside `copyOf`. */
export const scenarioCopyExceptValidator = v.object({
    name: v.optional(v.string()),
    basePower: v.optional(v.number()),
    baseToughness: v.optional(v.number()),
    colorOverride: v.optional(
        v.array(
            v.union(
                v.literal("W"),
                v.literal("U"),
                v.literal("B"),
                v.literal("R"),
                v.literal("G"),
                v.literal("C")
            )
        )
    ),
    additionalTypes: v.optional(
        v.array(
            v.union(
                v.literal("Creature"),
                v.literal("Planeswalker"),
                v.literal("Instant"),
                v.literal("Sorcery"),
                v.literal("Artifact"),
                v.literal("Enchantment"),
                v.literal("Land"),
                v.literal("Battle"),
                v.literal("Kindred")
            )
        )
    ),
    additionalSubtypes: v.optional(v.array(v.string())),
    additionalSupertypes: v.optional(
        v.array(
            v.union(
                v.literal("Basic"),
                v.literal("Legendary"),
                v.literal("Ongoing"),
                v.literal("Snow"),
                v.literal("World")
            )
        )
    ),
    additionalStaticAbilities: v.optional(v.array(v.string())),
    additionalActivatedAbilities: v.optional(
        v.array(v.object({ sourceCardId: v.string(), abilityId: v.string() }))
    ),
    noManaCost: v.optional(v.boolean()),
});

/**
 * CR 400.1 (issue #3516, PRD #3397) — ONE object an event names, in the spec's
 * own vocabulary. The wider cousin of `scenarioStackTargetValidator`: an
 * announced TARGET can only be a permanent, a player, a graveyard card or
 * another object on the stack, but a firing EVENT names objects in every zone
 * the spec places cards in — the creature that just died (its owner's
 * graveyard), the card that was discarded, the spell that was cast (the
 * stack).
 *
 * `nth` reads exactly as a target's does: the 0-based position among the
 * same-named cards in that zone, in the order `cards` places them. Omitted
 * means 0.
 *
 * A LIBRARY is deliberately not a zone here: the spec places no library card
 * by name (`libraryCount` fills it with basics), so an event naming one cannot
 * be rebuilt and is refused instead.
 */
export const scenarioZoneObjectRefValidator = v.object({
    zone: v.union(
        v.literal("battlefield"),
        v.literal("graveyard"),
        v.literal("exile"),
        v.literal("hand")
    ),
    name: v.string(),
    seat: v.union(v.literal("me"), v.literal("opp")),
    nth: v.optional(v.number()),
});

/**
 * CR 400.7d / 107.3m — the facts stamped on a card by the WAY it was cast or
 * entered, read later by its own abilities or by the engine
 * (`ScenarioCard.castRoute`). Each key is the `CardInstanceState` field of the
 * same name, carried verbatim; `SCENARIO_CAST_ROUTE_FIELDS` is the one table
 * the lowering, the rebuild and the normalizer iterate.
 *
 *  - `castOffSorceryTiming` (CR 307.1 / 117.1a) — cast when a sorcery could
 *    not have been: Necromancy's cleanup sacrifice reads it.
 *  - `chosenXOnCast` (CR 107.3m) — the X its spell was cast with, read by an
 *    enter trigger's `$source.chosenXOnCast` and by Ravenous.
 *  - `overloaded` — CR 702.96a, its Overload cost was paid.
 *  - `dashed` — CR 702.109a, its Dash cost was paid: the end-step return.
 *  - `impended` — CR 702.176a, its Impending cost was paid: the time
 *    counters and the type removal.
 *  - `escaped` — CR 702.138b, it was cast with Escape ("escapes with").
 *  - `echoPending` — CR 702.30a, Echo still owed at its next upkeep.
 *  - `madnessTriggerPending` — CR 702.35a, EXILE: the Madness cast trigger
 *    not yet put on the stack.
 *  - `castDeclinedExileRoute` (CR 601.2b) — the exile-cast route an
 *    announcement took.
 *  - `castUnderGraveyardPermission` (CR 601.2b) — GRAVEYARD: the announced
 *    cast runs under a charging graveyard play permission.
 *  - `acceptedEntryCounters` (CR 614.1c) — the counters an accepted
 *    as-enters answer owes the object as it enters.
 *  - `declinedEntryKeywords` — CR 702.136a, the Riot keyword (haste) a
 *    declined answer owes it instead.
 *  - `entryGrantRiders` (CR 400.7a) — triggered-ability grants waiting for the
 *    permanent this card becomes, keyed by definition id (never an instance).
 *
 * Any zone: each rides the card exactly where the engine leaves it.
 */
export const scenarioCastRouteValidator = v.object({
    castOffSorceryTiming: v.optional(v.boolean()),
    chosenXOnCast: v.optional(v.number()),
    overloaded: v.optional(v.boolean()),
    dashed: v.optional(v.boolean()),
    impended: v.optional(v.boolean()),
    escaped: v.optional(v.boolean()),
    echoPending: v.optional(v.boolean()),
    madnessTriggerPending: v.optional(v.boolean()),
    castDeclinedExileRoute: v.optional(v.boolean()),
    castUnderGraveyardPermission: v.optional(v.boolean()),
    acceptedEntryCounters: v.optional(v.record(v.string(), v.number())),
    declinedEntryKeywords: v.optional(v.array(v.string())),
    entryGrantRiders: v.optional(
        v.array(v.object({ sourceCardId: v.string(), abilityId: v.string() }))
    ),
    entryCounterRiders: v.optional(v.array(v.string())),
});

/**
 * Issue #12465 — the history a card keeps about ITSELF: what it has dealt
 * damage to, what has dealt damage to it, which of its once-only abilities
 * are spent (`ScenarioCard.history`). Each key is the `CardInstanceState`
 * field of the same name. The scalar and ability-keyed ones are carried
 * verbatim (an ability id is a definition's, never an instance's); the two
 * lists of OTHER objects are carried as spec references, because the rebuild
 * reassigns every instance id.
 *
 *  - `dealtDamageToOpponentThisTurn` (CR 120.3) — it dealt damage to a player
 *    other than its controller this turn: an end-step "if it dealt damage to
 *    an opponent this turn" reads it.
 *  - `dealtDeathtouchDamage` — CR 702.2b, the marker the CR 704.5h
 *    state-based action destroys the creature on.
 *  - `exhaustedAbilities` — CR 702.177a, the abilities it has activated that
 *    may be activated only once.
 *  - `triggersThisTurn` (CR 603.2) — per triggered-ability id, how often a
 *    capped ability ("triggers only twice each turn") fired this turn.
 *  - `actionsTakenThisTurn` (CR 603.2h) — the abilities whose "do this only
 *    once each turn" action its controller has taken.
 *  - `manaAddedByAbilitiesThisTurn` (CR 603.4) — the triggered abilities whose
 *    resolution added mana this turn.
 *  - `damagedBySources` (CR 120.1) — the sources that dealt it damage this
 *    turn, each by zone, name, seat and `nth`
 *    (`scenarioZoneObjectRefValidator`), in the engine's order.
 *  - `damagedPermanentsThisGame` (CR 120.1) — the permanents it has dealt
 *    damage to since it entered, likewise.
 *
 * A reference names an object in a zone the spec places cards in; one that
 * left them all (a token that ceased to exist, a card in a library) is not
 * lowered and `specFromState` says so in `dropped`. Any zone: each rides the
 * card exactly where the engine leaves it.
 */
export const scenarioCardHistoryValidator = v.object({
    dealtDamageToOpponentThisTurn: v.optional(v.boolean()),
    dealtDeathtouchDamage: v.optional(v.boolean()),
    exhaustedAbilities: v.optional(v.array(v.string())),
    triggersThisTurn: v.optional(v.record(v.string(), v.number())),
    actionsTakenThisTurn: v.optional(v.array(v.string())),
    manaAddedByAbilitiesThisTurn: v.optional(v.array(v.string())),
    damagedBySources: v.optional(v.array(scenarioZoneObjectRefValidator)),
    damagedPermanentsThisGame: v.optional(
        v.array(scenarioZoneObjectRefValidator)
    ),
});

/**
 * Issue #12466 — what ties a card to where it goes next or to what put it
 * where it is (`ScenarioCard.zoneChange`). Each key but the three references
 * (`exiledBy`, `createdBy`, `linkedToken`) is the `CardInstanceState` field of
 * the same name, carried verbatim.
 *
 *  - `exiledBy` — the `exiledBySourceId` link: the object that exiled this
 *    card "with it" (CR 607.2a), named by zone, name, seat and `nth` because
 *    the rebuild reassigns every instance id. Usually a permanent still on
 *    the battlefield; an ability already on the stack can still read the
 *    pile of a source that has since left (CR 608.2h), so any zone the spec
 *    places cards in.
 *  - `keywordsAtLeave` — CR 603.10a last-known information: the keywords
 *    the card had as it left the battlefield, read by a look-back trigger.
 *  - `exileOnDeath` — CR 614.1a: the lethal-damage state-based action exiles
 *    this creature instead of putting it into a graveyard; lasts the turn.
 *  - `exileOnLeave` — CR 614.1a: it is exiled instead of going to any other
 *    zone if it would leave the battlefield; lasts as long as the object.
 *  - `createdBy` — a token's `createdBy` link: the permanent that created it,
 *    which a linked ability of that permanent reads as "the token" or
 *    "tokens created with this creature" (CR 607.1). A zone reference, like
 *    `exiledBy`, for the same reason.
 *  - `linkedToken` — the creator's `linkedTokenId`, the reverse link: its
 *    "when the token leaves the battlefield" trigger looks back in time
 *    (CR 603.10a) and finds its token by this link once the token is gone.
 */
export const scenarioZoneChangeValidator = v.object({
    exiledBy: v.optional(scenarioZoneObjectRefValidator),
    createdBy: v.optional(scenarioZoneObjectRefValidator),
    linkedToken: v.optional(scenarioZoneObjectRefValidator),
    keywordsAtLeave: v.optional(v.array(v.string())),
    exileOnDeath: v.optional(v.boolean()),
    exileOnLeave: v.optional(v.boolean()),
});

/**
 * CR 608.2h / 607.2a — ONE binding row one of a card's abilities captured for
 * a later ability of the same card to read (`CardInstanceState
 * .capturedBindings`): the binding's `name` and its row, slot by slot. A row
 * is flat strings, and an instance id is a plain numeral, so a slot is never
 * classified by its value: the lowering reads the FAMILY of the binding off
 * the card's own Effect Scripts (the resolution checkpoint's rule,
 * `gre/resolutionCheckpoint.ts`) and writes a player slot as its `seat`, an
 * object slot as a zone reference (`scenarioZoneObjectRefValidator`) the
 * rebuild resolves to the reassigned id, and every other slot as a `scalar`.
 * A list, not a record, because a binding name starts with `$`, which a
 * Convex record key cannot.
 */
export const scenarioCapturedBindingValidator = v.object({
    name: v.string(),
    values: v.array(
        v.union(
            v.object({ kind: v.literal("scalar"), value: v.string() }),
            v.object({
                kind: v.literal("player"),
                seat: v.union(v.literal("me"), v.literal("opp")),
            }),
            v.object({
                kind: v.literal("object"),
                ref: scenarioZoneObjectRefValidator,
            })
        )
    ),
});

/**
 * A choice a player made for a card, kept on it and read by its abilities for
 * as long as it stays (`ScenarioCard.cardChoices`). Each key but
 * `capturedBindings` is the `CardInstanceState` field of the same name,
 * carried verbatim:
 *
 *  - `chosenName` — CR 614.12a: the card name chosen as it entered (Pithing
 *    Needle, Meddling Mage), read by its cast and activation restrictions.
 *  - `chosenSubtypes` — CR 614.12a: the creature or basic land types chosen
 *    as it entered (Cavern of Souls, Brass Herald, Illusionary Terrain).
 *  - `chosenModeId` — CR 614.12a: the mode a modal permanent chose as it
 *    entered, read by its mode-specific statics.
 *  - `pileLabel` — CR 509.1b: the pile a divider put this creature in, which
 *    the attacker's block restriction reads; it ends with the combat.
 *  - `chosenPlayer` — CR 614.1c: the seat chosen as it entered
 *    (`chosenPlayerId`, The Rack), which a later control change leaves alone.
 *    Omitted on a card that chooses an opponent, it is its controller's.
 *  - `capturedBindings` — CR 608.2h / 607.2a: the rows its abilities
 *    captured for a later one (Skyclave Apparition's exiled card), each a
 *    `scenarioCapturedBindingValidator`.
 *
 * Any zone: each rides the card exactly where the engine leaves it.
 */
export const scenarioCardChoicesValidator = v.object({
    chosenName: v.optional(v.string()),
    chosenSubtypes: v.optional(v.array(v.string())),
    chosenModeId: v.optional(v.string()),
    pileLabel: v.optional(v.string()),
    chosenPlayer: v.optional(v.union(v.literal("me"), v.literal("opp"))),
    capturedBindings: v.optional(v.array(scenarioCapturedBindingValidator)),
});

/** CR 611.2a — the phase boundary a lowered entry ends at. The spec mirror of
 *  the engine's stored `Duration`, with the one substitution the round trip
 *  needs: `playerId` becomes a SEAT, because every rebuild reassigns player
 *  ids the way it reassigns instance ids. An ABSENT `duration` on an entry is
 *  CR 611.2a's "if no duration is stated, it lasts until the end of the game"
 *  — the `indefinite` expiry, exactly as an omitted `spec.duration` already
 *  means an indefinite ANIMATION in the engine's own animate primitive. */
const scenarioContinuousEffectDurationValidator = v.object({
    phase: v.union(
        v.literal("end-of-turn"),
        v.literal("end-of-combat"),
        v.literal("upkeep"),
        v.literal("untap")
    ),
    /** Matching boundaries still to skip ("until end of your NEXT turn"). */
    skip: v.optional(v.number()),
    /** Whose boundary counts. Absent = any active player's. */
    player: v.optional(v.union(v.literal("me"), v.literal("opp"))),
});

/** CR 105.1 / 105.2 — one `Color`, the condition colours a delayed trigger
 *  carries. */
const scenarioColorValidator = v.union(
    v.literal("W"),
    v.literal("U"),
    v.literal("B"),
    v.literal("R"),
    v.literal("G"),
    v.literal("C")
);

const seatValidator = v.union(v.literal("me"), v.literal("opp"));

/** The card's combat rules that are a bare marker, named as the engine's
 *  fields: an attack requirement (CR 508.1d), the defender override
 *  (CR 702.3b), the "can't attack" / "can't block" / "can't be blocked"
 *  restrictions (CR 508.1c / 509.1b) and "blocks each attacker if able"
 *  (CR 509.1c). */
export const SCENARIO_CARD_COMBAT_FLAGS = [
    "mustAttackThisTurn",
    "canAttackDespiteDefenderThisTurn",
    "cantAttackThisTurn",
    "cantBlockThisTurn",
    "cantBeBlockedThisTurn",
    "mustBlockAllThisTurn",
] as const satisfies readonly (keyof CardInstanceState)[];

/** The game's combat rules that are a bare marker: "creatures can't attack"
 *  this turn or this combat / "can't block this turn" (CR 508.1c / 509.1b /
 *  611.2c), and the two ways an
 *  effect replaces who declares this combat's blocks (CR 509.1). */
export const SCENARIO_COMBAT_FLAGS = [
    "cantAttackThisTurn",
    "cantAttackThisCombat",
    "allCreaturesCantBlockThisTurn",
    "blocksPredeterminedThisCombat",
    "blocksDeclaredByAttacker",
] as const satisfies readonly (keyof GameState)[];

/**
 * The rules about attacking and blocking a resolved effect left on a
 * battlefield permanent (`ScenarioCard.combatRules`, lowered and seeded by
 * `gre/scenarioCombatRules.ts`), each key named after its engine field:
 *
 *  - the markers of `SCENARIO_CARD_COMBAT_FLAGS`;
 *  - `grantedAttackRequirements` — CR 508.1d: "attacks each combat if able"
 *    granted, one row per grant; `duration` absent = indefinite (CR 611.2a),
 *    `defender` the player it must attack;
 *  - `canBlockAdditional` — CR 509.1a: how many attackers beyond one it can
 *    block (999 = any number);
 *  - `mustBlockAttackersThisTurn` / `mustBlockAttackersThisCombat` —
 *    CR 509.1c / 702.39a: the attackers it must block if able;
 *  - `cantBeBlockedBySubtypesThisTurn` / `cantBeBlockedExceptByThisTurn` —
 *    CR 509.1b: which blockers it evades. A filter is the engine's own
 *    `PermanentFilter`, carried verbatim.
 */
export const scenarioCardCombatRulesValidator = v.object({
    mustAttackThisTurn: v.optional(v.literal(true)),
    canAttackDespiteDefenderThisTurn: v.optional(v.literal(true)),
    cantAttackThisTurn: v.optional(v.literal(true)),
    cantBlockThisTurn: v.optional(v.literal(true)),
    cantBeBlockedThisTurn: v.optional(v.literal(true)),
    mustBlockAllThisTurn: v.optional(v.literal(true)),
    grantedAttackRequirements: v.optional(
        v.array(
            v.object({
                duration: v.optional(scenarioContinuousEffectDurationValidator),
                defender: v.optional(seatValidator),
            })
        )
    ),
    canBlockAdditional: v.optional(v.number()),
    mustBlockAttackersThisTurn: v.optional(
        v.array(scenarioZoneObjectRefValidator)
    ),
    mustBlockAttackersThisCombat: v.optional(
        v.array(scenarioZoneObjectRefValidator)
    ),
    cantBeBlockedBySubtypesThisTurn: v.optional(v.array(v.string())),
    cantBeBlockedExceptByThisTurn: v.optional(v.array(v.any())),
});

/** See {@link scenarioCardCombatRulesValidator}. */
export type ScenarioCardCombatRules = Omit<
    Infer<typeof scenarioCardCombatRulesValidator>,
    "cantBeBlockedExceptByThisTurn"
> & { cantBeBlockedExceptByThisTurn?: PermanentFilter[] };

/**
 * The rules about attacking and blocking standing on the game
 * (`spec.combatRules`), each key named after its engine field:
 *
 *  - the markers of `SCENARIO_COMBAT_FLAGS`;
 *  - `allCreaturesMustAttack` — CR 508.1d: the player whose creatures attack
 *    this turn if able;
 *  - `playerAttackRequirements` — CR 508.1c: the player only creatures with
 *    flying or islandwalk can attack, until that player's next turn;
 *  - `combatBlockRestrictions` — CR 509.1b: attackers only a creature with
 *    flying or in the named pile can block this combat.
 */
export const scenarioCombatRulesValidator = v.object({
    cantAttackThisTurn: v.optional(v.literal(true)),
    cantAttackThisCombat: v.optional(v.literal(true)),
    allCreaturesCantBlockThisTurn: v.optional(v.literal(true)),
    blocksPredeterminedThisCombat: v.optional(v.literal(true)),
    blocksDeclaredByAttacker: v.optional(v.literal(true)),
    allCreaturesMustAttack: v.optional(seatValidator),
    playerAttackRequirements: v.optional(seatValidator),
    combatBlockRestrictions: v.optional(
        v.array(
            v.object({
                attacker: scenarioZoneObjectRefValidator,
                allowedPileLabel: v.string(),
            })
        )
    ),
});

/** See {@link scenarioCombatRulesValidator}. */
export type ScenarioCombatRules = Infer<typeof scenarioCombatRulesValidator>;

const manaSubstitutionBreadthValidator = v.union(
    v.literal("any-color"),
    v.literal("any-type")
);

/** One floating cost reduction: whose spells it reduces, and the engine's own
 *  amount and spell filter, carried verbatim. */
const spellCostReductionFields = {
    player: seatValidator,
    costReduction: v.any(),
    filter: v.optional(v.any()),
};

const manaSubstitutionGrantsValidator = v.optional(
    v.array(
        v.object({
            from: scenarioColorValidator,
            breadth: manaSubstitutionBreadthValidator,
        })
    )
);

/**
 * The effects standing on the game that change what a spell costs or what
 * mana pays for it (`spec.manaModifiers`, lowered and seeded by
 * `gre/scenarioManaModifiers.ts`), each key named after its engine field and
 * every player by seat:
 *
 *  - `spellCostReductionsThisTurn` / `spellCostReductionsUntilNextTurn` —
 *    CR 601.2f: "spells you cast cost {N} less", one row per effect since they
 *    add up; the second lasts until the next turn of `expiresAtTurnOf`
 *    (CR 611.2a);
 *  - `spellManaSubstitutionGrants` — CR 609.4b / 118.14: "for one spell this
 *    turn, spend mana as though it were any type / color", one entry per spell;
 *  - `manaSubstitutionGrantsThisTurn` — CR 609.4b: the same for every cost,
 *    for mana of the color `from`;
 *  - `manaProductionColorThisTurn` — CR 614.1a: the color a seat's spells and
 *    abilities produce instead of any other color;
 *  - `landManaRidersThisTurn` — what a land tapped for mana produces instead
 *    (`override`, CR 614.1a), or the mana an effect adds beside it
 *    (`additional`, whose source is that effect, CR 106.3): `player` the only
 *    seat whose taps it covers, `subtype` the only land type, `controller`
 *    whose effect adds the extra mana.
 */
export const scenarioManaModifiersValidator = v.object({
    spellCostReductionsThisTurn: v.optional(
        v.array(v.object(spellCostReductionFields))
    ),
    spellCostReductionsUntilNextTurn: v.optional(
        v.array(
            v.object({
                ...spellCostReductionFields,
                expiresAtTurnOf: seatValidator,
            })
        )
    ),
    spellManaSubstitutionGrants: v.optional(
        v.object({
            me: v.optional(v.array(manaSubstitutionBreadthValidator)),
            opp: v.optional(v.array(manaSubstitutionBreadthValidator)),
        })
    ),
    manaSubstitutionGrantsThisTurn: v.optional(
        v.object({
            me: manaSubstitutionGrantsValidator,
            opp: manaSubstitutionGrantsValidator,
        })
    ),
    manaProductionColorThisTurn: v.optional(
        v.object({
            me: v.optional(scenarioColorValidator),
            opp: v.optional(scenarioColorValidator),
        })
    ),
    landManaRidersThisTurn: v.optional(
        v.array(
            v.object({
                subtype: v.optional(v.string()),
                player: v.optional(seatValidator),
                color: scenarioColorValidator,
                mode: v.union(v.literal("additional"), v.literal("override")),
                controller: v.optional(seatValidator),
            })
        )
    ),
});

/** One floating cost reduction of {@link scenarioManaModifiersValidator}. */
export type ScenarioSpellCostReduction = {
    player: "me" | "opp";
    costReduction: CostReductionAmount;
    filter?: SpellFilter;
};

/** See {@link scenarioManaModifiersValidator}. */
export type ScenarioManaModifiers = Omit<
    Infer<typeof scenarioManaModifiersValidator>,
    "spellCostReductionsThisTurn" | "spellCostReductionsUntilNextTurn"
> & {
    spellCostReductionsThisTurn?: ScenarioSpellCostReduction[];
    spellCostReductionsUntilNextTurn?: (ScenarioSpellCostReduction & {
        expiresAtTurnOf: "me" | "opp";
    })[];
};

/** The mana a battery last noted (`ScenarioCard.notedMana` — Jeweled Amulet,
 *  Ice Cauldron): an amount per color, empty when none was spent, and the one
 *  card it may be spent on (CR 106.6), omitted when it may be spent on
 *  anything. */
export const scenarioNotedManaValidator = v.object({
    mana: v.record(v.string(), v.number()),
    castableCard: v.optional(scenarioZoneObjectRefValidator),
});

/** See {@link scenarioNotedManaValidator}. */
export type ScenarioNotedMana = Infer<typeof scenarioNotedManaValidator>;

/**
 * What comes after the decision in the turn order, left on a battlefield
 * permanent by a resolved effect (`ScenarioCard.turnStructure`, lowered and
 * seeded by `gre/scenarioTurnStructure.ts`), each key named after its engine
 * field:
 *
 *  - `skipNextUntap` — CR 502.3 / 701.43a: the permanent does not untap
 *    during its controller's next untap step, then the flag clears itself;
 *  - `untapLockedBy` — CR 502.3 / 611.2b: the permanents that hold it tapped
 *    for as long as each stays tapped, each a zone reference.
 */
export const scenarioCardTurnStructureValidator = v.object({
    skipNextUntap: v.optional(v.literal(true)),
    untapLockedBy: v.optional(v.array(scenarioZoneObjectRefValidator)),
});

/** See {@link scenarioCardTurnStructureValidator}. */
export type ScenarioCardTurnStructure = Infer<
    typeof scenarioCardTurnStructureValidator
>;

/**
 * The changes to the turn structure standing on the game
 * (`spec.turnStructure`), each key named after its engine field, every player
 * by seat:
 *
 *  - `extraTurns` — CR 500.7: the queue of extra turns, in the engine's
 *    order (the last one is taken first);
 *  - `scheduledExtraTurns` — CR 500.7: an extra turn owed directly after
 *    `afterNextTurnOf`'s next turn, `armed` while that turn is in progress;
 *  - `extraPhases` — CR 500.8: the added phases owed by this turn;
 *  - `extraCombatsThisTurn` — CR 500.8: how many added combats this turn has
 *    already entered;
 *  - `skipDrawStepThisTurn` — CR 504.1 / 614.10: the seats whose draw step
 *    is skipped this turn;
 *  - `skipNextTurn` — CR 614.10 / 614.10a: how many of each seat's coming
 *    turns are skipped.
 */
export const scenarioTurnStructureValidator = v.object({
    extraTurns: v.optional(v.array(seatValidator)),
    scheduledExtraTurns: v.optional(
        v.array(
            v.object({
                player: seatValidator,
                afterNextTurnOf: seatValidator,
                armed: v.optional(v.literal(true)),
            })
        )
    ),
    extraPhases: v.optional(v.array(v.object({ kind: v.literal("combat") }))),
    extraCombatsThisTurn: v.optional(v.number()),
    skipDrawStepThisTurn: v.optional(v.array(seatValidator)),
    skipNextTurn: v.optional(
        v.object({ me: v.optional(v.number()), opp: v.optional(v.number()) })
    ),
});

/** See {@link scenarioTurnStructureValidator}. The phase kind is the engine's
 *  own, so a kind added there reds `tsc` at the lowering. */
export type ScenarioTurnStructure = Omit<
    Infer<typeof scenarioTurnStructureValidator>,
    "extraPhases"
> & { extraPhases?: { kind: ExtraPhase["kind"] }[] };

/**
 * The continuous-effect overlays a resolved effect left on a
 * permanent, which the layer system reads to compute what the permanent IS
 * and which nothing on the rebuilt board could re-derive
 * (`ScenarioCard.overlays`). Battlefield only: every one of them ends when
 * the permanent leaves (CR 400.7).
 *
 *  - `subtypeAdds` — CR 205.1b / 613.1d: the subtypes an effect added "in
 *    addition to its other types" (`CardInstanceState.subtypeAddHolds`,
 *    amass's "It becomes an Orc", Guide of Souls' Angel), in CR 613.7
 *    timestamp order. The timestamps are not carried: the rebuild re-mints
 *    them, in this order, above the board's own sources, or where
 *    `ScenarioCard.timestamps` ranks them.
 *  - `monstrous` — CR 701.37b: the monstrous designation.
 *  - `ringBearer` — CR 701.54b: its controller's Ring-bearer designation.
 *  - `saddled` — CR 702.171b: the saddled designation, which ends with the
 *    turn.
 *  - `solved` — CR 720.3b: the solved designation of a Case.
 *  - `classLevel` — CR 717.2b: the level a permanent reached.
 *  - `regenerationShields` — CR 701.19a: regeneration shields standing on
 *    it this turn; `cantBeRegeneratedThisTurn` — CR 701.19c;
 *    `damageLockThisTurn` — CR 615.12 / 614.9: damage dealt to it can't be
 *    prevented or dealt instead to another object this turn.
 *
 * Three more are LEDGERS, each lowered as its rows in CR 613.7
 * timestamp order and re-minted, in that order, above the board's sources,
 * exactly as `subtypeAdds` is:
 *
 *  - `supertypeChanges` — CR 205.4a: one row per resolved "becomes snow" / "is
 *    no longer snow" (`CardInstanceState.supertypeHolds`, Arcum's
 *    Weathervane). A later row outranks an earlier opposite one, so the order
 *    is the outcome.
 *  - `typeLineSets` — CR 205.1a: the card types a resolved effect SET
 *    (`typeLineHolds`, the DSK "Enduring" cycle's "it's an enchantment").
 *  - `textChanges` — CR 612.2: a resolved text change (`textChangeHolds`,
 *    Magical Hack's land word, Sleight of Mind's colour word), applied in
 *    CR 613.7 timestamp order.
 *
 * The colour and subtype SETS a resolved effect left are lowered the same
 * way (rows in timestamp order, re-minted above the board's sources):
 *
 *  - `colorSets` — CR 105.3 / 613.1e: the layer-5 colour ledger
 *    (`colorOverride` and, while a timed row is live,
 *    `temporaryColorOverrides`): each row a colour SET, the last one the
 *    colours the permanent shows. A row with a `duration` ends at its own
 *    boundary (CR 611.2a); only the FIRST row may lack one (the indefinite
 *    set underneath the timed ones).
 *  - `subtypeSets` — CR 205.1a / 305.7: a subtype line a resolved effect SET,
 *    at most one indefinite (`indefiniteSubtypeSet`, Figure of Destiny's
 *    "becomes a Kithkin Spirit") and one timed (`temporarySubtypeChange`,
 *    Orcish Farmer's "becomes a Swamp until its controller's next untap
 *    step"), in timestamp order. `restoreSubtypes` is the line each record
 *    restores, carried verbatim.
 *
 * The overlays that name ANOTHER object carry it as a zone reference
 * (`scenarioZoneObjectRefValidator`), resolved to the rebuilt instance once
 * the whole board is placed:
 *
 *  - `control` — CR 613.1b / 108.3: the layer-2 control ledger a resolving
 *    ability left (`controlChanges`: Aladdin, Old Man of the Sea, Ray of
 *    Command), its rows in timestamp order, each with the controller it
 *    installs, its source, and its "for as long as" condition (CR 611.2b) or
 *    duration (CR 611.2a). `owner` is the card's owner and `base` the
 *    controller layer 2 starts from; the card itself is placed under the
 *    seat that controls it now, the last row's controller.
 *  - `sourceTappedPT` — CR 611.2b: P/T held "for as long as [the source]
 *    remains tapped" (`sourceTappedPTMods`, Ashnod's Battle Gear).
 *  - `enchantRestriction` — CR 303.4: an enchant clause granted with the Aura
 *    subtype (`grantedEnchantRestriction`, Necromancy's "enchant creature put
 *    onto the battlefield with Necromancy"); `host` is its instance form.
 *  - `abilityLosses` — CR 613.1f: each "loses all abilities" a resolved effect
 *    left (`abilityLossHolds`: Oko's Elk), in timestamp order. A `source` is
 *    the permanent it lasts as long as (CR 611.2b, Tishana's Tidebinder);
 *    without one it does not end. One a static ability makes is not here: the
 *    rebuilt source makes it again.
 *
 * And the abilities a resolved effect GRANTED it with no duration:
 *
 *  - `abilityGrants` — CR 611.2a: each activated or triggered ability a
 *    resolving ability granted (`grantedActivatedAbilities` /
 *    `grantedTriggeredAbilities` rows with neither `auraId` nor `duration`:
 *    Urza's Saga's chapters, an entry grant rider), in CR 613.7 timestamp
 *    order, the template's card by name. A grant a static ability on the
 *    battlefield makes is not here: the rebuilt source makes it again.
 */
/** CR 205.4a — the `CardSupertype` union, member for member. */
const scenarioSupertypeValidator = v.union(
    v.literal("Basic"),
    v.literal("Legendary"),
    v.literal("Ongoing"),
    v.literal("Snow"),
    v.literal("World")
);

/** CR 205.2a — the `CardType` union, member for member. */
const scenarioCardTypeValidator = v.union(
    v.literal("Creature"),
    v.literal("Planeswalker"),
    v.literal("Instant"),
    v.literal("Sorcery"),
    v.literal("Artifact"),
    v.literal("Enchantment"),
    v.literal("Land"),
    v.literal("Battle"),
    v.literal("Kindred")
);

export const scenarioCardOverlaysValidator = v.object({
    subtypeAdds: v.optional(v.array(v.string())),
    monstrous: v.optional(v.literal(true)),
    ringBearer: v.optional(v.literal(true)),
    saddled: v.optional(v.literal(true)),
    solved: v.optional(v.literal(true)),
    classLevel: v.optional(v.number()),
    regenerationShields: v.optional(v.number()),
    cantBeRegeneratedThisTurn: v.optional(v.literal(true)),
    damageLockThisTurn: v.optional(v.literal(true)),
    // The `CardSupertype` union, member for member, for the same reason.
    supertypeChanges: v.optional(
        v.array(
            v.object({
                add: v.optional(v.array(scenarioSupertypeValidator)),
                remove: v.optional(v.array(scenarioSupertypeValidator)),
            })
        )
    ),
    // The `CardType` union, member for member, for the reason
    // `scenarioAnimationValidator.additionalTypes` gives.
    typeLineSets: v.optional(
        v.array(
            v.array(
                v.union(
                    v.literal("Creature"),
                    v.literal("Planeswalker"),
                    v.literal("Instant"),
                    v.literal("Sorcery"),
                    v.literal("Artifact"),
                    v.literal("Enchantment"),
                    v.literal("Land"),
                    v.literal("Battle"),
                    v.literal("Kindred")
                )
            )
        )
    ),
    textChanges: v.optional(
        v.array(
            v.object({
                kind: v.union(v.literal("land-type"), v.literal("color-word")),
                from: v.string(),
                to: v.string(),
                duration: v.optional(scenarioContinuousEffectDurationValidator),
            })
        )
    ),
    colorSets: v.optional(
        v.array(
            v.object({
                colors: v.array(scenarioColorValidator),
                duration: v.optional(scenarioContinuousEffectDurationValidator),
            })
        )
    ),
    subtypeSets: v.optional(
        v.array(
            v.object({
                subtypes: v.array(v.string()),
                restoreSubtypes: v.array(v.string()),
                duration: v.optional(scenarioContinuousEffectDurationValidator),
                family: v.optional(v.literal("creature")),
            })
        )
    ),
    control: v.optional(
        v.object({
            owner: v.union(v.literal("me"), v.literal("opp")),
            base: v.union(v.literal("me"), v.literal("opp")),
            changes: v.array(
                v.object({
                    controller: v.union(v.literal("me"), v.literal("opp")),
                    previous: v.union(v.literal("me"), v.literal("opp")),
                    source: scenarioZoneObjectRefValidator,
                    condition: v.optional(
                        v.union(
                            v.object({
                                kind: v.literal("controller-controls-source"),
                                controller: v.union(
                                    v.literal("me"),
                                    v.literal("opp")
                                ),
                            }),
                            v.object({
                                kind: v.literal("source-tapped-and-power-ge"),
                            }),
                            v.object({ kind: v.literal("source-tapped") })
                        )
                    ),
                    duration: v.optional(
                        scenarioContinuousEffectDurationValidator
                    ),
                    tapOnLoss: v.optional(v.literal(true)),
                })
            ),
        })
    ),
    sourceTappedPT: v.optional(
        v.array(
            v.object({
                power: v.number(),
                toughness: v.number(),
                source: scenarioZoneObjectRefValidator,
            })
        )
    ),
    enchantRestriction: v.optional(
        v.object({
            types: v.optional(v.array(scenarioCardTypeValidator)),
            players: v.optional(v.literal(true)),
            host: v.optional(scenarioZoneObjectRefValidator),
            typeOrSubtype: v.optional(
                v.object({
                    types: v.array(scenarioCardTypeValidator),
                    subtypes: v.array(v.string()),
                    supertypes: v.optional(v.array(scenarioSupertypeValidator)),
                })
            ),
        })
    ),
    abilityLosses: v.optional(
        v.array(
            v.object({ source: v.optional(scenarioZoneObjectRefValidator) })
        )
    ),
    abilityGrants: v.optional(
        v.array(
            v.object({
                kind: v.union(v.literal("activated"), v.literal("triggered")),
                card: v.string(),
                abilityId: v.string(),
                origin: v.optional(v.literal("card-abilities")),
            })
        )
    ),
});

/**
 * CR 601.3 — the permissions to cast or play a card from a zone other than
 * the hand, kept on that card (`ScenarioCard.castPermission`). Each key is the
 * `CardInstanceState` field of the same name, carried verbatim, except the two
 * grantees, named by seat since a rebuild reassigns the player ids.
 *
 *  - `castableFromExile*` / `castFromExile*` — the one grant an effect left on
 *    a card in exile: who holds it, its window (turn numbers count
 *    `spec.turn`, the `…OwnTurn` / `…OwnUpkeep` ones the grantee's
 *    `spec.turnsTaken`), whether it lets a land be PLAYED (CR 305.1), and its
 *    cost terms: waived or replaced (CR 118.9), raised (CR 601.2f), payable
 *    with any colour or type (CR 609.4b), standing only under a board
 *    condition (CR 611.2b). `castFromExileNotAsAdventure` is CR 716.3d's "not
 *    as an Adventure this way".
 *  - `plottedOnTurn` / `foretold` + `foretoldOnTurn` + `grantedForetellCost` /
 *    `warpExiledOnTurn` — CR 702.170d / 702.143a, 702.143d / 702.185a, the
 *    card's own designations, each castable from the turn after that one.
 *  - `castableFromGraveyard*` / `castFromGraveyard*` — the same grant on a
 *    card in a graveyard, with CR 614.1a's "exile it instead" rider.
 *  - `grantedFlashback` — CR 702.34a, a flashback cost an effect gave it.
 *  - `discardedOnTurn` — CR 702.187b/c, the turn its owner discarded it into
 *    the graveyard it sits in (mayhem's "if you discarded it this turn").
 *
 * The one-flag knobs (`castableFromExile`, `adventured`, `plotted`,
 * `warpExiled`) stay the shape for what they stage exactly; this block is
 * written for everything else, and wins over a knob set beside it. Costs and
 * the condition are the engine's own data, so they are opaque here, as a
 * delayed trigger's `effects` are.
 */
export const scenarioCastPermissionValidator = v.object({
    castableFromExileBy: v.optional(v.union(v.literal("me"), v.literal("opp"))),
    castableFromExileUntilTurn: v.optional(v.number()),
    castableFromExileUntilOwnTurn: v.optional(v.number()),
    castableFromExileUntilOwnUpkeep: v.optional(v.number()),
    castableFromExileFromTurn: v.optional(v.number()),
    castableFromExileFromOwnTurn: v.optional(v.number()),
    castableFromExileIncludesLand: v.optional(v.boolean()),
    castFromExileNotAsAdventure: v.optional(v.boolean()),
    castFromExileWithoutPayingManaCost: v.optional(v.boolean()),
    castFromExileManaSubstitution: v.optional(
        v.union(v.literal("any-color"), v.literal("any-type"))
    ),
    castFromExileCostIncrease: v.optional(v.any()),
    castFromExileAlternativeCost: v.optional(v.any()),
    castableFromExileCondition: v.optional(v.any()),
    plottedOnTurn: v.optional(v.number()),
    foretold: v.optional(v.boolean()),
    foretoldOnTurn: v.optional(v.number()),
    grantedForetellCost: v.optional(v.any()),
    warpExiledOnTurn: v.optional(v.number()),
    castableFromGraveyardBy: v.optional(
        v.union(v.literal("me"), v.literal("opp"))
    ),
    castableFromGraveyardUntilTurn: v.optional(v.number()),
    castableFromGraveyardIncludesLand: v.optional(v.boolean()),
    castFromGraveyardWithoutPayingManaCost: v.optional(v.boolean()),
    castFromGraveyardExilesOnResolve: v.optional(v.boolean()),
    grantedFlashback: v.optional(v.any()),
    discardedOnTurn: v.optional(v.number()),
});

/**
 * CR 610.3 / 603.7a (issue #12466) — ONE exile-and-return holding record
 * (`GameState.exileHeld`): a permanent exiled "until" its source leaves the
 * battlefield (or, for a coffin, becomes untapped), returned when the
 * source's trigger resolves. Every object is a spec reference, because the
 * rebuild reassigns every instance id:
 *
 *  - `source` — the holding permanent (the bundle's `sourceId`); after it has
 *    left, the card it left as, which its waiting return trigger names.
 *  - `host` — the exiled permanent; its owner is the seat of the exile zone
 *    it sits in, the zone it returns from under its owner's control.
 *  - `attached` — the Auras exiled with it, in attachment order (CR 303.4).
 *  - `meldPartners` — the other card of a melded host (CR 713.8c).
 *  - `counters` — the counters noted on it as it was exiled (CR 122);
 *    omitted means none were noted.
 *  - `returnTapped` — it returns tapped.
 */
export const scenarioExileHeldValidator = v.object({
    source: scenarioZoneObjectRefValidator,
    host: scenarioZoneObjectRefValidator,
    attached: v.optional(v.array(scenarioZoneObjectRefValidator)),
    meldPartners: v.optional(v.array(scenarioZoneObjectRefValidator)),
    counters: v.optional(v.record(v.string(), v.number())),
    returnTapped: v.optional(v.boolean()),
});

/**
 * CR 613.7 (issue #14687) — where a card's continuous effects stand in the
 * order the whole board applies them in (`ScenarioCard.timestamps`). Each value
 * is a RANK in one numbering shared by every card of both seats, every emblem
 * (`ScenarioEmblem.timestamp`) and every registry entry
 * (`ScenarioContinuousEffect.timestamp`): lower applies earlier. Never an engine
 * stamp. The lowering writes them only when a rebuild without them would mint
 * another order, so an absent field means "`me`'s battlefield, then `opp`'s,
 * then what resolved effects left".
 *
 *  - `static` — the object itself, whose static abilities share its timestamp
 *    (CR 613.7a / 613.7d): a permanent, or a card functioning from a graveyard;
 *  - `animation` — the animate call (`animated`);
 *  - `counters` — CR 613.7c: each keyword counter, by counter type;
 *  - the rest — one rank per row of the `overlays` ledger of the same name
 *    (`control`: per row of its `changes`).
 */
export const scenarioCardTimestampsValidator = v.object({
    static: v.optional(v.number()),
    animation: v.optional(v.number()),
    counters: v.optional(v.record(v.string(), v.number())),
    subtypeAdds: v.optional(v.array(v.number())),
    supertypeChanges: v.optional(v.array(v.number())),
    typeLineSets: v.optional(v.array(v.number())),
    textChanges: v.optional(v.array(v.number())),
    subtypeSets: v.optional(v.array(v.number())),
    colorSets: v.optional(v.array(v.number())),
    control: v.optional(v.array(v.number())),
    abilityLosses: v.optional(v.array(v.number())),
    abilityGrants: v.optional(v.array(v.number())),
});

/** See {@link scenarioCardTimestampsValidator}. */
export type ScenarioCardTimestamps = Infer<
    typeof scenarioCardTimestampsValidator
>;

/** A single card placement — mirrors the `cards[]` entry of
 *  `debugSetupScenario` (`convex/game.ts`). */
export const scenarioCardValidator = v.object({
    name: v.string(),
    owner: v.union(v.literal("me"), v.literal("opp")),
    // CR 111 / 707.2 — this entry places a TOKEN, not a card: `name` is then a
    // token-catalogue key (`convex/cards/tokenCatalogue.ts`), not a card name,
    // and the builder creates it through `createTokenPermanents`. Battlefield
    // only (CR 111.7: a token in any other zone ceases to exist).
    token: v.optional(v.boolean()),
    zone: v.optional(
        v.union(
            v.literal("hand"),
            v.literal("battlefield"),
            v.literal("library"),
            v.literal("graveyard"),
            v.literal("exile")
        )
    ),
    tapped: v.optional(v.boolean()),
    count: v.optional(v.number()),
    position: v.optional(v.number()),
    attachedTo: v.optional(v.string()),
    damageMarked: v.optional(v.number()),
    faceDown: v.optional(v.boolean()),
    // CR 701.58a — with `faceDown`, BATTLEFIELD: the face-down permanent is a
    // CLOAKED one (a 2/2 with ward {2}, turned up for its mana cost when it is
    // a creature card, CR 701.58b) rather than the morph / manifest a bare
    // `faceDown` stages. Ignored without `faceDown`.
    cloaked: v.optional(v.boolean()),
    // CR 708.2a / 708.6 — with `faceDown`, BATTLEFIELD, `count` 1: the
    // reference `attachedTo` and the combat name lists use for this
    // permanent. A face-down permanent has no name (CR 708.2a), so a presented
    // name cannot point at it, and CR 708.6 requires face-down permanents to
    // be told apart; the handle is that differentiation. An opaque string,
    // unique in the spec (the lowering mints `face-down #N`, numbered in
    // battlefield order), revealing nothing the board does not show. A
    // reference equal to a handle binds that permanent before any name lookup.
    handle: v.optional(v.string()),
    // CR 712.6d — BATTLEFIELD, a nonmodal double-faced card: placed with its
    // BACK face up (a Saga returned transformed, a flipped werewolf). The
    // entry names the FRONT face; the builder re-stamps the back face through
    // the engine's own transform stamp. A nonmodal back face has no name of
    // its own to place (its definition is synthesized), which is why this is
    // a knob and not a name, unlike a modal back face (CR 712.6e). With
    // `copyOf`, `copyOf` names the copied FRONT face and the copy is the
    // object turned back face up (CR 707.8).
    transformed: v.optional(v.boolean()),
    // CR 709.5c — BATTLEFIELD, a permanent split card (a Room): the doors it
    // holds the unlocked designation of, `[]` for neither. The designations
    // ride the presented definition id (ADR 0123 §1), which a name cannot
    // carry: a Room's name resolves to its parent, both doors unlocked.
    // Absent = placed as named, both unlocked.
    unlockedDoors: v.optional(
        v.array(v.union(v.literal("left"), v.literal("right")))
    ),
    faceDownExile: v.optional(v.boolean()),
    castableFromExile: v.optional(v.boolean()),
    // CR 305.9 (issue #1689) — only when this is ALSO set does
    // `castableFromExile` grant the LAND-INCLUSIVE shape (Headliner
    // Scarlett / Expressive Iteration); omitted/false stages the cast-only
    // shape (Ice Cauldron / Robber of the Rich / Ragavan). See
    // `scenarioBuilder.ts` for the full rationale.
    castableFromExileIncludesLand: v.optional(v.boolean()),
    // CR 702.170c/d — stage the card as plotted on an earlier turn, so its
    // owner's permission is open; beside `castableFromExile`, the two coexist.
    plotted: v.optional(v.boolean()),
    // CR 702.185a/b — stage the card as warped out on an earlier turn, so its
    // owner's recast permission is open.
    warpExiled: v.optional(v.boolean()),
    // CR 702.185a (issue #9875) — BATTLEFIELD: the permanent was cast for its
    // warp cost and still awaits its end-step exile (`CardInstanceState.
    // warped`). The Warp trigger's resolution exiles its subject only while
    // this marker stands (CR 400.7), so a declared `keywordTrigger` naming a
    // permanent rebuilt without it would resolve to nothing.
    warped: v.optional(v.boolean()),
    // CR 702.88a / 702.35a (issue #9875) — EXILE: the card was exiled by its
    // own Rebound / Madness ability and awaits its reflexive cast-trigger
    // (`CardInstanceState.reboundExiled` / `madnessExiled`). That trigger's
    // resolution opens the cast window only on a card still carrying the
    // flag, for the same reason as `warped` above.
    reboundExiled: v.optional(v.boolean()),
    madnessExiled: v.optional(v.boolean()),
    // CR 716.3d — EXILE: an Adventured Card. Its Adventure resolved, so its
    // owner may play it for as long as it remains exiled, but not as an
    // Adventure under that permission. Lowered to the open-ended grant plus
    // `CardInstanceState.castFromExileNotAsAdventure`; `castableFromExile`'s
    // one-turn grant would re-offer the Adventure.
    adventured: v.optional(v.boolean()),
    counters: v.optional(v.record(v.string(), v.number())),
    // CR 602.5 (issue #3448) — per-turn activation tallies ALREADY SPENT,
    // keyed by ability id exactly as the engine's
    // `CardInstanceState.activationsThisTurn` is, so `{ "<abilityId>": 1 }`
    // makes an `oncePerTurn` ability read as already used and the rebuilt
    // position offers no activation of it. NOT battlefield-only: the engine
    // deliberately preserves the tally when a card LEAVES the battlefield and
    // clears it on the way back IN (`resetBattlefieldTransientState`,
    // CR 400.7 — the object that re-enters is a new one), so a graveyard /
    // exile card can legitimately carry one and a zone-limited field would
    // lower it lossily.
    activations: v.optional(v.record(v.string(), v.number())),
    // CR 608.2 / 514.2 (issue #3453) — per-turn TRIGGERED-ability resolution
    // tallies, keyed by triggered-ability id, for the ability whose SOURCE is
    // this card. The per-card half of `GameState.abilityResolutionCounts`,
    // whose own key is `${sourceInstanceId}:${abilityId}` — an instance id the
    // rebuild reallocates, so the tally can only be lowered onto the card that
    // owns it and re-keyed on the way back in. `{ "<abilityId>": 1 }` makes
    // "the first time this ability has resolved this turn" read as ALREADY
    // spent, so an escalating ability (Omnath, Locus of Creation; Scythecat
    // Cub) takes its second-resolution branch. Any zone, like `activations`
    // above: the trigger's source may have left the battlefield since.
    abilityResolutions: v.optional(v.record(v.string(), v.number())),
    // CR 606.3 — the per-PERMANENT loyalty-activation tally, kept apart from
    // `activations` (CR 602.5, per ability) because the engine keeps the two
    // as separate tallies: `loyaltyActivationsThisTurn` gates every loyalty
    // ability of the permanent at once, whichever one was activated. `1` makes
    // a planeswalker that already activated this turn rebuild with its
    // allowance spent. Omitted means 0.
    loyaltyActivations: v.optional(v.number()),
    attackedLastTurn: v.optional(v.boolean()),
    summoningSick: v.optional(v.boolean()),
    // CR 106.4 / 603.3 (issue #3451) — the two TAP-IRREVERSIBILITY markers.
    // `manaCommitted`: this source's mana has been spent on a spell or an
    // activation whose cost is already paid, so `tapUntap`'s untap-to-refund
    // toggle refuses it. `tapTriggerCommitted`: its most-recent tap-for-mana
    // put a triggered ability on the stack (City of Brass, a third-party
    // Manabarbs), which CR 603.3 gives no undo of, so the same toggle refuses
    // it for the other reason. Battlefield only, and both are cleared at the
    // untap step (CR 502) — a scenario opening BEFORE its controller's untap
    // step is where they mean anything. Without them a rebuilt tapped land
    // offers an untap the live position had already forbidden.
    manaCommitted: v.optional(v.boolean()),
    tapTriggerCommitted: v.optional(v.boolean()),
    // CR 502.1 (issue #3451) — the snapshot taken at the top of this
    // permanent's controller's untap step: was it untapped when the step
    // began? Read by upkeep triggers phrased "if ~ started the turn untapped"
    // (Rasputin Dreamweaver, LEG). The rebuild never RUNS an untap step, so
    // this cannot be re-derived from `tapped`: a permanent tapped at the top
    // of the step and untapped since is untapped with the flag FALSE, and one
    // untapped then tapped since is tapped with it TRUE. Battlefield only.
    startedTurnUntapped: v.optional(v.boolean()),
    // CR 702.33d / 603.4 — the cast facts a permanent keeps from the spell it
    // was: kicked or not, the per-Kicker and the non-kicker additional-cost
    // payment records (CR 702.33d), and the mana spent to cast it (CR 601.2h).
    // Each is snapshotted from the stack item as the spell resolves, read by
    // an "if it was kicked" intervening-if, and spread onto every ability and
    // trigger the permanent puts on the stack. Battlefield only.
    wasKicked: v.optional(v.boolean()),
    kickerPayments: v.optional(v.record(v.string(), v.number())),
    unkickedCostPayments: v.optional(v.record(v.string(), v.number())),
    notedManaSpentOnCast: v.optional(v.record(v.string(), v.number())),
    // CR 608.2h / 603.10a — the counters this card had as it LEFT the
    // battlefield (`CardInstanceState.countersAtLeave`): last known
    // information, never a live counter set (CR 122.2). A dies trigger waiting
    // on the stack spreads its source, so the rebuilt card hands it to the
    // trigger item ("for each +1/+1 counter on this permanent", modular).
    // Off the battlefield.
    countersAtLeave: v.optional(v.record(v.string(), v.number())),
    // CR 400.7 — GRAVEYARD: the card was put there from anywhere THIS turn
    // (`CardInstanceState.putIntoGraveyardThisTurn`), the stamp a "card put
    // into a graveyard this turn" target filter reads; `"battlefield"` names
    // that origin ("put there from the battlefield this turn").
    putIntoGraveyardThisTurn: v.optional(
        v.union(v.boolean(), v.literal("battlefield"))
    ),
    // CR 608.2n / 701.6a — the card reached its graveyard off the stack as a
    // CAST spell, resolved or countered (`CardInstanceState.
    // castSpellInGraveyard`): the evaluator keeps its mana value on its
    // caster's curve. Rides the card into any later zone until it next leaves
    // the stack, so it is lowered wherever the card carries it.
    castSpellInGraveyard: v.optional(v.boolean()),
    // CR 302.6 / 400.7 — the permanent's CONTROLLER changed at some point this
    // turn (`GameState.controlChangedThisTurn`, the break ledger
    // `hasControlledSinceTurnStart` reads beside the `enteredOnTurn` stamp):
    // neither its old nor its new controller has controlled it continuously
    // since the turn began, so its tap abilities and its attack wait. The
    // rebuild reassigns every instance id, so the ledger rides the card.
    controlChangedThisTurn: v.optional(v.boolean()),
    // CR 702.74a — BATTLEFIELD: the permanent's evoke cost was paid
    // (`CardInstanceState.evoked`), the marker its evoke sacrifice trigger's
    // condition reads, spread onto every trigger it puts on the stack.
    evoked: v.optional(v.boolean()),
    // CR 400.7d — how the card was cast and what its entry still owes; see
    // `scenarioCastRouteValidator`.
    castRoute: v.optional(scenarioCastRouteValidator),
    // Issue #12465 — the damage and once-only history the card keeps about
    // itself; see `scenarioCardHistoryValidator`.
    history: v.optional(scenarioCardHistoryValidator),
    // Issue #12466 — the card's linked exile and zone-change riders; see
    // `scenarioZoneChangeValidator`.
    zoneChange: v.optional(scenarioZoneChangeValidator),
    // CR 614.12a / 608.2h — the choices kept on the card; see
    // `scenarioCardChoicesValidator`.
    cardChoices: v.optional(scenarioCardChoicesValidator),
    // CR 601.3 — the permissions to cast or play it from where it is; see
    // `scenarioCastPermissionValidator`.
    castPermission: v.optional(scenarioCastPermissionValidator),
    // CR 723.3a / 723.3b — BATTLEFIELD: whether the permanent is prepared,
    // stated only where it is not what the card enters as: `true` on one an
    // effect made prepared, `false` on one that "enters prepared" and has
    // become unprepared since. Omitted stages what the card says. Its exiled
    // copy (CR 723.3c) follows from it and is never an entry of its own.
    prepared: v.optional(v.boolean()),
    // Issue #12471 — the continuous-effect overlays left on the permanent;
    // see `scenarioCardOverlaysValidator`.
    overlays: v.optional(scenarioCardOverlaysValidator),
    // CR 508.1 / 509.1 — the rules about attacking and blocking left on the
    // permanent; see `scenarioCardCombatRulesValidator`.
    combatRules: v.optional(scenarioCardCombatRulesValidator),
    // CR 502.3 / 701.43a / 611.2b — the untap restrictions left on the
    // permanent; see `scenarioCardTurnStructureValidator`.
    turnStructure: v.optional(scenarioCardTurnStructureValidator),
    // The mana a battery noted; see `scenarioNotedManaValidator`.
    notedMana: v.optional(scenarioNotedManaValidator),
    // CR 707.2 / 111.1 — with `token`, the token is CREATED AS a copy of
    // `copyOf` (a token born a copy of a printed card has no token shape of
    // its own to name); `name` then repeats the copied name and is not read.
    copyOf: v.optional(v.string()),
    // CR 707.9b — the copy's "except" clause, applied with `copyOf`: see
    // `scenarioCopyExceptValidator`.
    copyExcept: v.optional(scenarioCopyExceptValidator),
    // CR 208.2 / 611.1 (issue #3459) — this permanent is ANIMATED: see
    // `scenarioAnimationValidator` above. Battlefield only.
    animated: v.optional(scenarioAnimationValidator),
    // CR 613.7 (issue #14687) — the order its continuous effects apply in; see
    // `scenarioCardTimestampsValidator`.
    timestamps: v.optional(scenarioCardTimestampsValidator),
});

/** The phases a debug scenario may OPEN in — the `Phase` union
 *  (`convex/gre/types.ts`) minus the transient steps a saved board never wants
 *  to start on (`MULLIGAN` / `UNTAP` / `CLEANUP`, plus `FIRST_STRIKE_DAMAGE`,
 *  which only exists while first-strike damage is being dealt).
 *
 *  ONE vocabulary for every surface that offers a phase: the LLM generator's
 *  JSON-schema enum (`convex/debugScenarioGenerator.core.ts`) and the admin
 *  form's phase select (`src/components/debug/debug-scenario-spec-fields.tsx`).
 *  They disagreed until issue #3463 — the form offered `BEGINNING` / `COMBAT` /
 *  `ENDING`, which are not `Phase` members at all, so picking one wrote a phase
 *  the builder casts straight onto `state.phase` and no step ever matches,
 *  while a generated `DECLARE_ATTACKERS` had no option to render against and
 *  was silently dropped on the next edit. */
export const SCENARIO_PHASES = [
    "UPKEEP",
    "DRAW",
    "PRECOMBAT_MAIN",
    "BEGINNING_OF_COMBAT",
    "DECLARE_ATTACKERS",
    "DECLARE_BLOCKERS",
    "COMBAT_DAMAGE",
    "END_OF_COMBAT",
    "POSTCOMBAT_MAIN",
    "END_STEP",
] as const;

/** The full spec accepted by the save path — the `debugSetupScenario` args
 *  minus `gameId`. Only `cards` is required; everything else defaults in the
 *  builder. */
/**
 * CR 106.6 (issue #3460) — the spend restrictions a unit of floating mana can
 * carry, mirrored against the engine's own `ManaRestriction` union rather than
 * hand-listed: the `satisfies` reds `tsc` the day the engine gains a member, so
 * the load path below cannot start REFUSING a restriction the engine enforces.
 * That matters because a unit is all-or-nothing there: a unit whose restriction
 * cannot be read is dropped entirely, never kept restriction-less, since a unit
 * carrying no restriction at all is UNRESTRICTED mana (CR 106.6 —
 * `restrictedUnitAllowsSpell`), which is strictly more permissive than what was
 * written.
 */
const MANA_RESTRICTION_PRESENCE = {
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
} satisfies Record<ManaRestriction, true>;

/** The restriction members a spec may name, derived from the mirror above. */
export const SCENARIO_MANA_RESTRICTIONS = Object.keys(
    MANA_RESTRICTION_PRESENCE
) as ManaRestriction[];

/** CR 106.4 (issue #3460) — one seat's floating mana pool: colour-keyed
 *  amounts, the shape `PlayerState.manaPool` itself has. A dynamic-key record
 *  like a card's `counters`; the KEYS are checked against `MANA_COLORS` on the
 *  load path and again by the builder, which throws on a colour the engine
 *  cannot spend rather than seeding mana that would sit in the pool forever. */
export const scenarioManaPoolValidator = v.record(v.string(), v.number());

/** One unit of restricted floating mana (CR 106.6) — `PlayerState.
 *  restrictedMana`'s own shape minus its one INSTANCE-keyed field,
 *  `castableCardId` (Ice Cauldron): it names an instance id, and every rebuild
 *  reassigns those, so a lowered id would name an object the rebuilt board does
 *  not contain. `specFromState` reports such a unit instead of lowering it.
 *
 *  `restriction`'s member list is BUILT from `SCENARIO_MANA_RESTRICTIONS`
 *  above rather than re-typed as literals, so the write path, the read type and
 *  the engine's own union have exactly one home; the tolerant LOAD path
 *  (`normalizeScenarioSpec`) re-checks a raw stored string against the same
 *  list — a row on disk never passed through this validator, and the admin
 *  preview normalizes hand-typed JSON before the write validator ever sees it
 *  (`debug-scenario-preview.tsx`) — and DROPS THE UNIT when it does not match,
 *  for the reason on the mirror above. */
export const scenarioRestrictedManaValidator = v.object({
    color: v.string(),
    amount: v.number(),
    restriction: v.optional(
        v.union(...SCENARIO_MANA_RESTRICTIONS.map((r) => v.literal(r)))
    ),
    /** CR 106.6 (issue #9388) — the creature type a
     *  `chosen-type-creature-spell` unit is keyed on, snapshotted at deposit. */
    chosenCreatureType: v.optional(v.string()),
    /** CR 106.6 riders (Delighted Halfling, Arena of Glory) — what happens to
     *  the spell this mana is spent on, orthogonal to which spells it may pay
     *  for. */
    cantBeCounteredRider: v.optional(v.boolean()),
    hasteRider: v.optional(v.boolean()),
    /** CR 702.189a (firebending, issue #3235) — the unit's LIFETIME, not a
     *  rider: it says nothing about the spell the mana is spent on, only that
     *  the unit survives the CR 500.5 emptying until the boundary it names.
     *  A closed literal for the same reason `restriction` is a closed union —
     *  a spec must not be able to name a duration the engine never honours. */
    persistsUntil: v.optional(
        v.union(v.literal("end-of-combat"), v.literal("end-of-turn"))
    ),
});

/** CR 113.1b / 611.2a — one activated ability granted to a PLAYER until a
 *  duration (`PlayerState.grantedAbilities`, Channel's "pay 1 life: add {C}"
 *  until end of turn), the grantee by seat and the template's card by name:
 *  the engine stores a reference to an ability on a card DEFINITION
 *  (`sourceCardId` + `abilityId`), looked up at activation time. Its
 *  `grant-N` handle is minted afresh on the rebuild, in the declared order.
 *  `grantedAtTurn` is the turn it was granted on. */
export const scenarioGrantedAbilityValidator = v.object({
    player: v.union(v.literal("me"), v.literal("opp")),
    card: v.string(),
    abilityId: v.string(),
    duration: scenarioContinuousEffectDurationValidator,
    grantedAtTurn: v.optional(v.number()),
});

/** CR 114.2 / 114.4 — one emblem in a player's command zone, owned and
 *  controlled by that player: its owner by seat and its definition by the
 *  emblem registry's key (`convex/cards/emblems.ts`), which carries every
 *  ability the emblem has (CR 114.3). The display fields are the definition's,
 *  and the `emblem-N` handle and the CR 613.7d timestamp are minted afresh on
 *  the rebuild, in the declared order. `timestamp` is its rank among them, see
 *  `scenarioCardTimestampsValidator`. */
export const scenarioEmblemValidator = v.object({
    owner: v.union(v.literal("me"), v.literal("opp")),
    emblem: v.string(),
    timestamp: v.optional(v.number()),
    // CR 701.54c — on The Ring: how many times it has tempted its owner.
    temptations: v.optional(v.number()),
});

/** CR 726.3 / 610.3 — one "until an opponent becomes the monarch" watch
 *  (Palace Jailer, `GameState.monarchReturnWatch`): the source whose
 *  exile-and-return record the next crowning of an opponent of `controller`
 *  releases, as a zone reference resolved on the finished board, so it names
 *  the same object as that record's `source` (`exileHeld`). */
export const scenarioMonarchReturnWatchValidator = v.object({
    source: scenarioZoneObjectRefValidator,
    controller: v.union(v.literal("me"), v.literal("opp")),
});

/** CR 614.1c — the "as it enters" answers a land entry in progress already
 *  made (`StagedEntryAnswers`), the ones a rebuild can name: a chosen player
 *  by seat, everything else verbatim. */
export const scenarioLandEntryAnswersValidator = v.object({
    chosenSubtypes: v.optional(v.array(v.string())),
    chosenName: v.optional(v.string()),
    chosenPlayer: v.optional(v.union(v.literal("me"), v.literal("opp"))),
    entersTapped: v.optional(v.literal(true)),
    acceptedEntryCounters: v.optional(v.record(v.string(), v.number())),
    declinedEntryKeywords: v.optional(v.array(v.string())),
});

/** CR 305.1 / 614.12a / 614.12 (issue #15033) — a land entry in progress
 *  whose choice is still owed. `land` names where the land sits on the
 *  rebuilt board: the zone it is played from (hand, graveyard, exile), or the
 *  battlefield for a land an effect put there whose CR 614.12 payment is
 *  still owed. `awaiting` is which point of the entry it stopped at: its own
 *  "as it enters" choices, none answered yet, or the payment. `face` is the
 *  CR 712.9 face the play chose (absent: front); `answers` the as-enters
 *  answers already given. The prompt is never declared: the rebuild replays
 *  the entry through the engine and the choice regenerates (ADR 0127). */
export const scenarioLandEntryValidator = v.object({
    land: scenarioZoneObjectRefValidator,
    player: v.union(v.literal("me"), v.literal("opp")),
    awaiting: v.union(v.literal("as-enters"), v.literal("entry-payment")),
    face: v.optional(v.literal("back")),
    answers: v.optional(scenarioLandEntryAnswersValidator),
});

/** CR 601.3b — one "you may cast <spells> as though they had flash" grant,
 *  `GameState.castTimingFlashGrants`' own entry with the grantee named by seat
 *  rather than by player id (a rebuild reassigns the ids). `cardTypes` narrows
 *  the grant to those card types (Teferi, Time Raveler's +1: `["Sorcery"]`);
 *  omitted grants it for every spell. The "until your next turn" expiry is the
 *  engine's start-of-turn sweep, so the entry carries no duration. */
export const scenarioCastTimingFlashGrantValidator = v.object({
    player: v.union(v.literal("me"), v.literal("opp")),
    cardTypes: v.optional(
        v.array(
            v.union(
                v.literal("Creature"),
                v.literal("Planeswalker"),
                v.literal("Instant"),
                v.literal("Sorcery"),
                v.literal("Artifact"),
                v.literal("Enchantment"),
                v.literal("Land"),
                v.literal("Battle"),
                v.literal("Kindred")
            )
        )
    ),
});

/** CR 601.3 / 514.2 — one "can't cast spells this turn" lock,
 *  `GameState.cannotCastSpellsThisTurn`'s own entry with the locked player
 *  named by seat (a rebuild reassigns the ids). `cardTypes` narrows the lock
 *  to spells with one of those types, `excludeCardTypes` to spells with none
 *  of them ("noncreature spells"); both omitted lock every spell. */
export const scenarioCastLockValidator = v.object({
    player: v.union(v.literal("me"), v.literal("opp")),
    cardTypes: v.optional(v.array(scenarioCardTypeValidator)),
    excludeCardTypes: v.optional(v.array(scenarioCardTypeValidator)),
});

/** CR 611.2a / 514.2 — one `GameState.playerRestrictions` entry, the player
 *  named by seat: `kind` is the rule imposed (CR 119.7 can't gain life,
 *  CR 702.50b can't cast spells), `duration: "turn"` ends it at cleanup and
 *  an omitted duration lasts the rest of the game. */
export const scenarioPlayerRestrictionValidator = v.object({
    player: v.union(v.literal("me"), v.literal("opp")),
    kind: v.union(
        v.literal("cantGainLife"),
        v.literal("cantCastSpells"),
        v.literal("cantCastOutsideHand")
    ),
    duration: v.optional(v.literal("turn")),
    untilNextTurnOf: v.optional(v.union(v.literal("me"), v.literal("opp"))),
});

const seatFlagsValidator = v.optional(
    v.object({
        me: v.optional(v.boolean()),
        opp: v.optional(v.boolean()),
    })
);

const maxHandSizeValidator = v.optional(
    v.union(v.number(), v.literal("unlimited"))
);

/** What a player may not do, or what may not be done to them, left behind by
 *  a resolved effect with no permanent to carry it — the Scenario Spec's
 *  player-restriction fields, spread into BOTH `scenarioSpecValidator` and
 *  `debugSetupScenario`'s `args` so the two cannot drift. Each is omitted
 *  when no seat carries it, and the builder clears the engine field first, so
 *  an omission rebuilds "unrestricted". */
export const scenarioPlayerRestrictionFields = {
    // CR 601.3 / 514.2 — the "can't cast spells this turn" locks, the shape
    // `scenarioCastLockValidator` documents.
    cannotCastSpellsThisTurn: v.optional(v.array(scenarioCastLockValidator)),
    // CR 602.5 / 514.2 — the seats that can't activate non-mana abilities
    // this turn.
    cannotActivateAbilitiesThisTurn: seatFlagsValidator,
    // CR 611.2c / 101.2 / 514.2 — the seats whose spells can't be countered
    // this turn.
    spellCounterImmunityThisTurn: seatFlagsValidator,
    // CR 611.2a — the seats owed "the next spell you cast this turn can't be
    // countered".
    nextSpellCounterImmunityThisTurn: seatFlagsValidator,
    // CR 702.16b / 702.16e — the seats with protection from everything until
    // their next turn.
    playerProtectionFromEverything: seatFlagsValidator,
    // CR 611.2a — the player restrictions with no object to carry them, the
    // shape `scenarioPlayerRestrictionValidator` documents.
    playerRestrictions: v.optional(v.array(scenarioPlayerRestrictionValidator)),
    // CR 402.2 — a seat's maximum hand size override, a number or
    // "unlimited".
    maxHandSizeOverride: v.optional(
        v.object({ me: maxHandSizeValidator, opp: maxHandSizeValidator })
    ),
};

/** CR 733.1a — one Pass Until Action intent (`PassUntilActionIntent`), the
 *  seat named by seat and its baseline — the stack objects the press said it
 *  was fine with — as indices into `spec.stack`, bottom first, since a
 *  rebuild reassigns the ids the engine keys them by. */
export const scenarioPassUntilActionValidator = v.object({
    player: seatValidator,
    ignoredStack: v.array(v.number()),
});

/** One seat's Phase Stops (`PhaseSkipPrefs`, ADR 0077): per phase, whether
 *  the seat's own-turn and opponent-turn windows are skipped. */
const scenarioPhaseSkipPrefsValidator = v.record(
    v.string(),
    v.object({ self: v.boolean(), opponent: v.boolean() })
);

const scenarioPlayerPreferencesValidator = v.optional(
    v.object({
        discardRouting: v.optional(
            v.union(v.literal("library"), v.literal("graveyard"))
        ),
    })
);

/** How a seat asked the engine to act for it — the client automation and
 *  preference fields of the Scenario Spec, spread into BOTH
 *  `scenarioSpecValidator` and `debugSetupScenario`'s `args` so the two
 *  cannot drift. Each changes what the engine does on the seat's behalf, so
 *  a position carrying one is a different position without it. Omitted
 *  means none, and the builder clears the engine field first. */
export const scenarioClientAutomationFields = {
    // CR 117.3c / 117.4 — the caster whose pass the engine takes when the
    // response window comes back to them.
    singleShotAutoPass: v.optional(seatValidator),
    // CR 733.1a — the seats passing for the rest of the turn (Pass Turn),
    // in the engine's order.
    autoPassPlayers: v.optional(v.array(seatValidator)),
    // CR 733.1a — the seats whose Pass Turn waits for their next priority.
    queuedEndTurn: v.optional(v.array(seatValidator)),
    // CR 733.1a — the armed and the queued Pass Until Action intents, the
    // shape `scenarioPassUntilActionValidator` documents.
    passUntilAction: v.optional(v.array(scenarioPassUntilActionValidator)),
    queuedPassUntilAction: v.optional(
        v.array(scenarioPassUntilActionValidator)
    ),
    // CR 614.1a / 701.9a — a seat's "may … instead" opt-outs: a discard
    // routed to the graveyard rather than the library top.
    playerPreferences: v.optional(
        v.object({
            me: scenarioPlayerPreferencesValidator,
            opp: scenarioPlayerPreferencesValidator,
        })
    ),
    // Each seat's Phase Stops, the windows the drain passes for it.
    seatSkipPrefs: v.optional(
        v.object({
            me: v.optional(scenarioPhaseSkipPrefsValidator),
            opp: v.optional(scenarioPhaseSkipPrefsValidator),
        })
    ),
    // CR 603.3b / 404.3 — the seats whose trigger and graveyard orderings
    // the engine answers itself.
    autoOrderSeats: v.optional(v.array(seatValidator)),
};

/** CR 601.3 — ONE player-wide permission to play lands and/or cast spells
 *  from a graveyard this turn (`GameState.graveyardPlayPermissionThisTurn`,
 *  ADR 0093), the player named by seat. `source` is the object that granted
 *  it, omitted when it is in no zone the spec can name: only its identity as
 *  the key of a once-per-turn use is read, so the rebuild mints one. */
export const scenarioGraveyardPlayPermissionValidator = v.object({
    player: seatValidator,
    source: v.optional(scenarioZoneObjectRefValidator),
    actions: v.array(v.union(v.literal("play-land"), v.literal("cast"))),
    cardTypes: v.optional(v.array(scenarioCardTypeValidator)),
    maxManaValue: v.optional(v.number()),
    oncePerTurn: v.optional(v.boolean()),
    yourTurnOnly: v.optional(v.boolean()),
    additionalCost: v.optional(v.literal("forage")),
    entersWithCounter: v.optional(v.literal("finality")),
});

/** ONE once-per-turn graveyard permission already used this turn
 *  (`GameState.graveyardPlayPermissionUsesThisTurn`), keyed by the source it
 *  was used under: `source` names it in its zone, or `permission` is the index
 *  in `graveyardPlayPermissionThisTurn` of the entry whose source the spec
 *  cannot name. Exactly one of the two. */
export const scenarioGraveyardPermissionUseValidator = v.object({
    player: seatValidator,
    source: v.optional(scenarioZoneObjectRefValidator),
    permission: v.optional(v.number()),
});

/** The player-wide permissions to cast or play from a zone other than the
 *  hand, spread into BOTH `scenarioSpecValidator` and `debugSetupScenario`'s
 *  `args` so the two cannot drift. All three end at cleanup (CR 514.2);
 *  omitted means none, and the builder clears the engine field first. */
export const scenarioCastPermissionFields = {
    graveyardPlayPermissionThisTurn: v.optional(
        v.array(scenarioGraveyardPlayPermissionValidator)
    ),
    graveyardPlayPermissionUsesThisTurn: v.optional(
        v.array(scenarioGraveyardPermissionUseValidator)
    ),
    // CR 400.11b — how many cards a seat may still play from outside the game
    // this turn; `outsideGame` and `companion` are the cards.
    outsideGamePlaysThisTurn: v.optional(
        v.object({ me: v.optional(v.number()), opp: v.optional(v.number()) })
    ),
};

/** CR 702 — the STRUCTURED parameter of a parameterised keyword grant, the
 *  spec mirror of the engine's own `ContinuousEffectKeywordParameter`
 *  (`gre/continuousEffects.ts`). Lowered rather than pre-rendered for the
 *  reason the engine stores it structurally: an entry that carries its
 *  parameter is re-rendered at every read (`renderKeyword`), so a grant
 *  rebuilt from a spec moves with the board exactly as the live one did. */
const scenarioKeywordParameterValidator = v.union(
    v.object({ kind: v.literal("protection"), qualities: v.array(v.string()) }),
    v.object({ kind: v.literal("landwalk"), subtype: v.string() }),
    v.object({ kind: v.literal("count"), count: v.number() })
);

/** CR 613 — what a lowered registry entry DOES. The subset of the engine's
 *  `ContinuousEffectInlinePayload` a presented card NAME can carry whole:
 *  layer 6's keyword grant / removal / total ability loss, and layer 7's three
 *  P/T shapes. Everything else in that union points back at an object the
 *  rebuild has no id for — a `template` payload indexes its source card's own
 *  `staticEffects[]`, an `activated-grant` names an ability on a definition —
 *  so `specFromState` REPORTS those entries per-entry instead of lowering
 *  them (`CONTINUOUS_EFFECT_PAYLOAD_DISPOSITION`, `gre/scenarioBuilder.ts`,
 *  is the single table that says which is which, and reds `tsc` when the
 *  engine union gains a member). */
const scenarioContinuousEffectPayloadValidator = v.union(
    v.object({
        kind: v.literal("pt-modify"),
        power: v.number(),
        toughness: v.number(),
    }),
    v.object({
        kind: v.literal("pt-set"),
        power: v.optional(v.number()),
        toughness: v.optional(v.number()),
    }),
    v.object({ kind: v.literal("pt-switch") }),
    v.object({
        kind: v.literal("keyword-grant"),
        keyword: v.string(),
        parameter: v.optional(scenarioKeywordParameterValidator),
    }),
    v.object({ kind: v.literal("keyword-remove"), keyword: v.string() }),
    v.object({ kind: v.literal("ability-loss") }),
    // CR 205.4a / 105.3 (issue #12830) — layers 4 and 5's supertype and
    // colour changes: the snapshot a lingering static leaves when its source
    // departs (`gre/lingeringStatics.ts`, CR 611.3b + a stated duration).
    v.object({
        kind: v.literal("supertype-change"),
        add: v.optional(v.array(scenarioSupertypeValidator)),
        remove: v.optional(v.array(scenarioSupertypeValidator)),
    }),
    v.object({
        kind: v.literal("color-change"),
        add: v.optional(v.array(scenarioColorValidator)),
        set: v.optional(v.array(scenarioColorValidator)),
    })
);

const scenarioSeatValidator = v.union(v.literal("me"), v.literal("opp"));

/** CR 603.7c — ONE value a pending delayed trigger carries for its body
 *  (`DelayedTriggerInstance.payload`), in the kind the body reads it as when
 *  it fires: a player, one card, or a frozen list of cards. Only a body run
 *  through `runDelayedTriggerBody` carries one here, and that body reads each
 *  value by looking it up — so the kind is the lookup's, never a guess. */
export const scenarioDelayedPayloadValueValidator = v.union(
    v.object({ kind: v.literal("player"), seat: scenarioSeatValidator }),
    v.object({
        kind: v.literal("object"),
        ref: scenarioZoneObjectRefValidator,
    }),
    v.object({
        kind: v.literal("objects"),
        refs: v.array(scenarioZoneObjectRefValidator),
    })
);

/**
 * CR 603.7a (issue #12470) — ONE delayed triggered ability waiting for its
 * event (`GameState.delayedTriggers`). Every object is a spec reference and
 * every player a seat, because the rebuild reassigns every id:
 *
 *  - `id` — the engine's `delayed-N` handle, kept verbatim: N is the creation
 *    moment a fired body compares a transform against (CR 701.27g), and the
 *    handle is how a prevention shield reports to its watch.
 *  - `card` — the definition that owns the trigger, by name.
 *  - `triggerId`, `timing`, `oracleText`, `effects`, `scheduledOnTurn`,
 *    `expiresAfterOwnTurn`, `targetRequirement`, `blockerColors`,
 *    `preventedSourceColors`, `head` — the engine's own values.
 *  - `controller` — CR 603.7d / 603.7e: the seat that controlled what created
 *    it.
 *  - `payload` — the values its body reads, by binding name.
 *  - `targetPlayer` — the seat whose step it waits for.
 *  - `watch` — the object an instance-watch timing waits on.
 *  - `source` — the object that created it (CR 603.7d / 603.7e); omitted
 *    when that object is in no zone at all.
 *  - `reboundCard`, `warpCard` — the card a Rebound or Warp trigger acts on.
 */
export const scenarioDelayedTriggerValidator = v.object({
    id: v.optional(v.string()),
    card: v.string(),
    triggerId: v.string(),
    controller: scenarioSeatValidator,
    timing: v.string(),
    payload: v.optional(
        v.record(v.string(), scenarioDelayedPayloadValueValidator)
    ),
    effects: v.optional(v.array(v.any())),
    oracleText: v.optional(v.string()),
    targetPlayer: v.optional(scenarioSeatValidator),
    scheduledOnTurn: v.optional(v.number()),
    expiresAfterOwnTurn: v.optional(v.number()),
    targetRequirement: v.optional(v.any()),
    watch: v.optional(scenarioZoneObjectRefValidator),
    source: v.optional(scenarioZoneObjectRefValidator),
    blockerColors: v.optional(v.array(scenarioColorValidator)),
    preventedSourceColors: v.optional(v.array(scenarioColorValidator)),
    head: v.optional(v.any()),
    reboundCard: v.optional(scenarioZoneObjectRefValidator),
    warpCard: v.optional(scenarioZoneObjectRefValidator),
});

/** CR 603.7 / 514.2 (issue #12470) — ONE turn-scoped lifegain watch
 *  (`GameState.damageTriggeredLifegain`, Glyph of Life): when the `watch`
 *  permanent is dealt combat damage by an attacker, `controller` gains that
 *  much life, until `duration` ends. */
export const scenarioDamageTriggeredLifegainValidator = v.object({
    watch: scenarioZoneObjectRefValidator,
    controller: scenarioSeatValidator,
    duration: scenarioContinuousEffectDurationValidator,
});

/** CR 615 / 614.9 — whom a shield protects or a redirect lands on: a seat, or
 *  a permanent by zone reference (the engine's `{ type, id }`). */
const scenarioShieldRecipientValidator = v.union(
    v.object({ type: v.literal("player"), seat: scenarioSeatValidator }),
    v.object({
        type: v.literal("permanent"),
        ref: scenarioZoneObjectRefValidator,
    })
);

/** CR 202.2 / 205.2 — a source filter the shield rechecks when the damage
 *  would be dealt (CR 609.7b): an OR-set of colours, and a card type. */
const scenarioShieldSourceMatchValidator = v.object({
    colors: v.optional(v.array(scenarioColorValidator)),
    cardType: v.optional(scenarioCardTypeValidator),
});

/**
 * Issue #12476 — the standing shields a resolved effect left on the GAME,
 * one key per engine list of the same name, each entry its engine shape with
 * every object a zone reference (resolved on the finished board) and every
 * player a seat. They leave every move legal and change what the move DOES
 * (an attack into a Fog), so a position rebuilt without them is a different
 * position.
 *
 *  - `preventionEffects` — CR 615.1a: the next damage `source` would
 *    deal to `player` is prevented (Circle of Protection); `match` is
 *    CR 609.7b's rechecked qualifier, `then` CR 615.5's additional effect,
 *    its dealer the last known information of the resolved spell
 *    (CR 608.2h), its controller and owner by seat.
 *  - `targetPreventionShields` — CR 615.1: "prevent the next N damage" to a
 *    permanent or player, `remaining` left of `amount`; `tallyId` keys
 *    `preventionTallies`, the damage it has prevented so far.
 *  - `playerDamagePrevention` — CR 615.1: a player's shield against one
 *    source or a keyword class of sources, prevented whole or by half.
 *  - `preventAllCombatDamageThisTurn` — CR 615 (Fog);
 *    `damageUnpreventableThisTurn` — CR 615.12 (Stomp).
 *  - `sourcePreventionShields` — CR 615 / 510.1c: damage a source would deal,
 *    by reference or by filter; `recipient` narrows it to one player
 *    (CR 615.1a); `preventionWatchId` names the delayed trigger listening.
 *  - `recipientPreventionShields` — CR 615.1a: damage dealt to the
 *    permanents a seat controls, a filter re-read live.
 *  - `damageRedirections` — CR 614.9: the five redirection kinds.
 *  - `combatDamageRedirectToPermanent` — CR 614.9: unblocked attackers'
 *    damage to `player` dealt to `to` instead.
 *  - `damageCapShields` / `combatDamageImmunity` — CR 615: a combat-damage
 *    cap on a player, and "prevent all combat damage to and by" a permanent.
 *  - `destroyReplacementShields` — CR 614.1a: the next destruction of a
 *    permanent is replaced (Pyramids).
 *  - `graveyardBoundRedirectThisTurn` — CR 614.1a: an owner's graveyard-bound
 *    cards are exiled instead (Yawgmoth's Will).
 *  - `drawLookReplacements` — CR 614.1a: a player's next draw becomes a look
 *    at `x` cards (Aladdin's Lamp), in order.
 */
export const scenarioDamageShieldsValidator = v.object({
    preventionEffects: v.optional(
        v.array(
            v.object({
                source: scenarioZoneObjectRefValidator,
                player: scenarioSeatValidator,
                duration: scenarioContinuousEffectDurationValidator,
                match: v.optional(scenarioShieldSourceMatchValidator),
                then: v.optional(
                    v.object({
                        dealer: v.object({
                            controller: scenarioSeatValidator,
                            owner: scenarioSeatValidator,
                            cardId: v.optional(v.string()),
                            types: v.array(scenarioCardTypeValidator),
                            subtypes: v.array(v.string()),
                            staticAbilities: v.array(v.string()),
                        }),
                    })
                ),
            })
        )
    ),
    targetPreventionShields: v.optional(
        v.array(
            v.object({
                target: scenarioShieldRecipientValidator,
                remaining: v.number(),
                amount: v.optional(v.number()),
                duration: scenarioContinuousEffectDurationValidator,
                tallyId: v.optional(v.string()),
            })
        )
    ),
    playerDamagePrevention: v.optional(
        v.array(
            v.object({
                player: scenarioSeatValidator,
                source: v.optional(scenarioZoneObjectRefValidator),
                sourceStaticAbility: v.optional(v.string()),
                mode: v.union(v.literal("all"), v.literal("half-down")),
                remaining: v.number(),
                duration: scenarioContinuousEffectDurationValidator,
            })
        )
    ),
    preventionTallies: v.optional(v.record(v.string(), v.number())),
    preventAllCombatDamageThisTurn: v.optional(v.literal(true)),
    damageUnpreventableThisTurn: v.optional(v.literal(true)),
    sourcePreventionShields: v.optional(
        v.array(
            v.object({
                sources: v.optional(v.array(scenarioZoneObjectRefValidator)),
                match: v.optional(scenarioShieldSourceMatchValidator),
                combatOnly: v.optional(v.boolean()),
                recipient: v.optional(scenarioSeatValidator),
                assignsNone: v.optional(v.boolean()),
                preventionWatchId: v.optional(v.string()),
            })
        )
    ),
    recipientPreventionShields: v.optional(
        v.array(
            v.object({
                match: v.object({
                    controller: v.optional(scenarioSeatValidator),
                    cardType: v.optional(scenarioCardTypeValidator),
                    sourceColors: v.optional(v.array(scenarioColorValidator)),
                }),
                combatOnly: v.optional(v.boolean()),
            })
        )
    ),
    damageRedirections: v.optional(
        v.array(
            v.union(
                v.object({
                    kind: v.literal("prevent-from-source-gain-life"),
                    source: scenarioZoneObjectRefValidator,
                    player: scenarioSeatValidator,
                    duration: scenarioContinuousEffectDurationValidator,
                    origin: v.optional(v.string()),
                }),
                v.object({
                    kind: v.literal("to-self-redirect-to-owner"),
                    target: scenarioZoneObjectRefValidator,
                    remaining: v.number(),
                    duration: scenarioContinuousEffectDurationValidator,
                }),
                v.object({
                    kind: v.literal("from-source-to-permanent-redirect"),
                    source: v.optional(scenarioZoneObjectRefValidator),
                    target: scenarioZoneObjectRefValidator,
                    redirectTo: scenarioShieldRecipientValidator,
                    remaining: v.number(),
                    duration: scenarioContinuousEffectDurationValidator,
                }),
                v.object({
                    kind: v.literal("next-n-to-recipient-redirect"),
                    from: scenarioShieldRecipientValidator,
                    redirectTo: scenarioShieldRecipientValidator,
                    remaining: v.number(),
                    duration: scenarioContinuousEffectDurationValidator,
                }),
                v.object({
                    kind: v.literal("reflect-to-source-controller"),
                    source: scenarioZoneObjectRefValidator,
                    player: scenarioSeatValidator,
                    remaining: v.number(),
                    duration: scenarioContinuousEffectDurationValidator,
                })
            )
        )
    ),
    combatDamageRedirectToPermanent: v.optional(
        v.array(
            v.object({
                player: scenarioSeatValidator,
                to: scenarioZoneObjectRefValidator,
            })
        )
    ),
    damageCapShields: v.optional(
        v.array(
            v.object({ player: scenarioSeatValidator, maxDamage: v.number() })
        )
    ),
    combatDamageImmunity: v.optional(
        v.array(
            v.object({
                permanent: scenarioZoneObjectRefValidator,
                duration: scenarioContinuousEffectDurationValidator,
            })
        )
    ),
    destroyReplacementShields: v.optional(
        v.array(
            v.object({
                permanent: scenarioZoneObjectRefValidator,
                remaining: v.number(),
                duration: scenarioContinuousEffectDurationValidator,
            })
        )
    ),
    graveyardBoundRedirectThisTurn: v.optional(
        v.array(
            v.object({
                owner: scenarioSeatValidator,
                tagCounters: v.optional(v.record(v.string(), v.number())),
            })
        )
    ),
    drawLookReplacements: v.optional(
        v.array(v.object({ player: scenarioSeatValidator, x: v.number() }))
    ),
});

/** Issue #12476 — see {@link scenarioDamageShieldsValidator}. */
export type ScenarioDamageShields = Infer<
    typeof scenarioDamageShieldsValidator
>;
/** CR 615 / 614.9 — see `scenarioShieldRecipientValidator`. */
export type ScenarioShieldRecipient = Infer<
    typeof scenarioShieldRecipientValidator
>;

/** CR 611.2a / 613 (issue #3488, PRD #3397) — ONE Continuous Effects Registry
 *  entry left behind by a spell or ability that has already RESOLVED.
 *
 *  Split in two by `layer`, mirroring the engine's own `ContinuousEffectSlot`:
 *  CR 613.4 orders within SUBLAYERS, so a layer-7 entry must name one and no
 *  other layer may. */
const scenarioContinuousEffectFields = {
    /** The permanents the entry applies to, by PRESENTED card name — the
     *  `attachedTo` / `combat` convention, where a repeated name names a
     *  second instance. PER SEAT for the reason `combat.attackedThisTurn` is:
     *  a registry entry can name permanents on either battlefield (a pump on
     *  your creature, a "loses flying" on theirs), and a flat list could not
     *  say whose. */
    affected: v.object({
        me: v.optional(v.array(v.string())),
        opp: v.optional(v.array(v.string())),
    }),
    /** CR 611.2c — the controller of the effect, fixed when it was created.
     *  Carried by both lowerable expiries, and NOT derivable from `affected`:
     *  a keyword granted to an opponent's creature is controlled by the seat
     *  whose spell granted it. */
    controller: v.union(v.literal("me"), v.literal("opp")),
    /** CR 611.2a — absent means INDEFINITE ("until the end of the game"). */
    duration: v.optional(scenarioContinuousEffectDurationValidator),
    payload: scenarioContinuousEffectPayloadValidator,
    /** CR 604.3 — the effect comes from a characteristic-defining ability,
     *  which CR 613.8a clause (c) reads when deciding whether a dependency
     *  exists. Absent = false. */
    characteristicDefining: v.optional(v.boolean()),
    /** CR 613.7b — its rank in the board's timestamp order; see
     *  `scenarioCardTimestampsValidator`. */
    timestamp: v.optional(v.number()),
};

/** EXPORTED because `debugSetupScenario`'s own `args` validator
 *  (`convex/game.ts`) must declare the identical field: both live load paths
 *  spread a `normalizeScenarioSpec(...)` result straight into that mutation,
 *  so a field on this validator and absent from the mutation's args throws
 *  `ArgumentValidationError` at the Convex boundary before the handler runs —
 *  the sixth-site failure `debugSetupScenarioArgsLockStep.test.ts` exists to
 *  catch (issue #2147). */
export const scenarioContinuousEffectValidator = v.union(
    v.object({
        layer: v.union(
            v.literal(2),
            v.literal(3),
            v.literal(4),
            v.literal(5),
            v.literal(6)
        ),
        ...scenarioContinuousEffectFields,
    }),
    v.object({
        layer: v.literal(7),
        sublayer: v.union(
            v.literal("7a"),
            v.literal("7b"),
            v.literal("7c"),
            v.literal("7d")
        ),
        ...scenarioContinuousEffectFields,
    })
);

/**
 * CR 508.1a / 509.1a — ONE permanent a combat list names: its presented
 * name (or a face-down handle), or that name with `nth`, the 0-based position
 * of the intended permanent among the same-named permanents on the battlefield
 * the list is searched on, in the order `cards` places them.
 *
 * A bare name binds the first same-named permanent no earlier entry took, which
 * is exact until a same-named permanent stands beside it in a different role —
 * two Savannah Lions, one attacking and one held back — and then the rebuild
 * would hand the role to the other copy. `nth` is the stack target's existing
 * per-card ordering, not a new identity; a list resolves its `nth` entries
 * first and its bare names over what they left.
 */
export const scenarioCombatantRefValidator = v.union(
    v.string(),
    v.object({ name: v.string(), nth: v.number() })
);

/** CR 510.1 — a combatant by its place in the declared combat: an attacker
 *  SLOT (the list `blocking` indexes) or the index of a live entry in
 *  `combat.blockers`. */
export const scenarioCombatSideValidator = v.union(
    v.object({ attacker: v.number() }),
    v.object({ blocker: v.number() })
);

/** CR 510.1a-c — what a combat damage assignment assigns damage to: a
 *  combatant, a player by seat, or a planeswalker or battle on the defending
 *  battlefield by presented name (+ `nth`, as `combat.attackTargets` names
 *  one). */
export const scenarioDamageRecipientValidator = v.union(
    scenarioCombatSideValidator,
    v.object({ player: v.union(v.literal("me"), v.literal("opp")) }),
    v.object({ permanent: v.string(), nth: v.optional(v.number()) })
);

/**
 * CR 601.2c / 602.2b (issue #3513, PRD #3397) — ONE announced target of an
 * object on the declared stack, in the spec's own vocabulary: a NAME and a
 * SEAT, never an instance id, which every rebuild reassigns.
 *
 * Four shapes, the four `TargetSelection.type` members a real announcement can
 * carry. `"hand-card"` is deliberately not among them: it is never a real
 * announced target (issue #1101 — `lookDistribute`'s `bind` snapshots the kept
 * card so a later mana-value read resolves it there), so it is unrepresentable
 * here rather than refused by a check, and `lowerStack` reports it as residue.
 *
 * `nth` is the ONE place this vocabulary is more exact than `attachedTo`'s and
 * `combat`'s: it is the 0-based position of the intended permanent among the
 * same-named permanents in that zone, in the order `cards` places them (which
 * is the order `specFromState` captured them in). A name alone would resolve
 * by consuming the first unconsumed instance, and two same-named permanents —
 * one damaged, one not — would silently point the spell at the wrong one, on a
 * board whose candidate list is identical either way. `resolveCombatants`'s
 * consuming convention cannot be borrowed as-is for a second reason: CR 601.2c
 * lets ONE spell name the SAME object in two slots ("if the spell uses the word
 * 'target' in multiple places, the same object or player can be chosen once for
 * each instance" — the Plague Spores case, whose CR 608.2b example is about the
 * resolution-time LEGALITY of those two slots, not the permission to pick
 * them), which a consuming resolver cannot express at all. Omitted means 0.
 */
export const scenarioStackTargetValidator = v.union(
    v.object({
        kind: v.literal("permanent"),
        name: v.string(),
        seat: v.union(v.literal("me"), v.literal("opp")),
        nth: v.optional(v.number()),
    }),
    v.object({
        kind: v.literal("player"),
        seat: v.union(v.literal("me"), v.literal("opp")),
    }),
    // CR 111.7 / 601.2c — a spell or ability targeting another object ALREADY
    // on the stack (Counterspell, Tishana's Tidebinder), by its index in this
    // same array. The reference always points LOWER than the referring item's
    // own index: you can only target what is already there.
    v.object({
        kind: v.literal("stack"),
        index: v.number(),
    }),
    v.object({
        kind: v.literal("graveyard-card"),
        name: v.string(),
        seat: v.union(v.literal("me"), v.literal("opp")),
        nth: v.optional(v.number()),
    })
);

export const scenarioObjectRefValidator = v.union(
    scenarioZoneObjectRefValidator,
    // CR 405.1 — an object on the declared stack, by its index in `stack`.
    v.object({ zone: v.literal("stack"), index: v.number() })
);

/** CR 607.2q — one card exiled to pay a spell's cost, named among the cards in
 *  `seat`'s exile; `nth` as a target's (0-based among same-named cards there,
 *  omitted means 0). */
export const scenarioExiledCardRefValidator = v.object({
    name: v.string(),
    seat: v.union(v.literal("me"), v.literal("opp")),
    nth: v.optional(v.number()),
});

/** CR 118.8 / 608.2h — the last-known characteristics of the card or
 *  permanent given up for a spell's additional or alternative cost, read at
 *  resolution ("X is the discarded card's mana value"). A value snapshot: only
 *  `card`, the object it was taken of, is a reference, and is omitted when the
 *  object is in no zone the spec can name (nothing resolves through it). */
export const scenarioCostSnapshotValidator = v.object({
    card: v.optional(scenarioZoneObjectRefValidator),
    mv: v.number(),
    subtypes: v.optional(v.array(v.string())),
    power: v.optional(v.number()),
    toughness: v.optional(v.number()),
    colors: v.optional(
        v.array(
            v.union(
                v.literal("W"),
                v.literal("U"),
                v.literal("B"),
                v.literal("R"),
                v.literal("G"),
                v.literal("C")
            )
        )
    ),
    types: v.optional(v.array(v.string())),
    supertypes: v.optional(v.array(v.string())),
});

/** CR 602.2b / 608.2h — the permanent tapped to pay an activation cost. Read
 *  LIVE at resolution while it is on the battlefield, so `card` then names it
 *  there; once it has left, its last known power and toughness (stamped at
 *  its departure) are what the resolution reads, and `card` is only its
 *  identity — omitted when the object is in no zone the spec can name. */
export const scenarioCostTappedValidator = v.object({
    card: v.optional(scenarioZoneObjectRefValidator),
    lkiPower: v.optional(v.number()),
    lkiToughness: v.optional(v.number()),
});

/** CR 603.2 (issue #3516) — ONE field of a firing event. The tag says how the
 *  value travels: `scalar` has no identity in it and is copied verbatim,
 *  everything else is an id the rebuild must reassign. Which tag a given field
 *  takes is fixed by `EVENT_FIELD_KINDS` (`gre/triggerEventVocabulary.ts`),
 *  never by the writer. */
export const scenarioEventValueValidator = v.union(
    v.object({ kind: v.literal("scalar"), value: v.any() }),
    v.object({
        kind: v.literal("player"),
        seat: v.union(v.literal("me"), v.literal("opp")),
    }),
    v.object({ kind: v.literal("object"), ref: scenarioObjectRefValidator }),
    v.object({
        kind: v.literal("objects"),
        refs: v.array(scenarioObjectRefValidator),
    }),
    v.object({
        kind: v.literal("target"),
        target: scenarioStackTargetValidator,
    })
);

/**
 * CR 603.2 / 603.4 (issue #3516) — the EVENT a declared trigger fired on.
 *
 * Not decoration: the resolution branch for a triggered ability is guarded on
 * the item carrying one at all, the CR 603.4 intervening-if is re-checked
 * against it, an imperative `resolve(ctx, event)` reads it directly, and every
 * `$event.<field>` ref in an Effect Script flattens one of its fields
 * (ADR 0049). A trigger rebuilt without its event resolves to a different
 * board — which is why a trigger whose event this vocabulary cannot name is
 * refused rather than declared approximately.
 */
export const scenarioTriggerEventValidator = v.object({
    /** The `GameEvent["type"]` literal. Vouched by `EVENT_FIELD_KINDS`, which
     *  is exhaustive over the union. */
    type: v.string(),
    /** Every field the event carried, by its own name. Omitted for an event
     *  with no fields at all (`STATE_CHECK`, CR 603.8). */
    fields: v.optional(v.record(v.string(), scenarioEventValueValidator)),
});

/**
 * CR 608.2 (issue #5525) — the resolution checkpoint of the TOP object
 * on the declared stack: `step` is `StackItem.resolutionStep` (a `resolveSteps`
 * index, or an Effect Script's pre-order Op position), `collected` is
 * `StackItem.collectedChoices` with every id in it lowered to the spec's
 * reference vocabulary. The values reuse the event-field shapes because they
 * are the same three things an answer store holds — a scalar, a player, an
 * object; which shape each slot takes is decided by the binding's FAMILY
 * (`gre/resolutionCheckpoint.ts`), never by the writer.
 */
export const scenarioResolutionCheckpointValidator = v.object({
    step: v.number(),
    collected: v.optional(
        v.record(v.string(), v.array(scenarioEventValueValidator))
    ),
});

/**
 * CR 405.1 (issue #3513, PRD #3397) — ONE object on the declared stack.
 *
 * A top-level array rather than a `zone: "stack"` on `ScenarioCard`, because an
 * activated ability on the stack is NOT a card: its source permanent is already
 * on the battlefield, and a second `ScenarioCard` naming it would build a
 * second Rishadan Port and make every by-name battlefield match ambiguous. The
 * ARRAY ORDER is the LIFO semantics — index 0 is the bottom, the last entry
 * resolves first (CR 608.1).
 *
 * Three kinds ship here (issue #3516 added `trigger`). A TRIGGER is described
 * the way an `ability` is — by its SOURCE plus the ability's id — and carries
 * one thing neither of the others does: the `event` it fired on (CR 603.2),
 * which its resolution reads. The engine's own rule for the two ids
 * (CR 113.7a) is written by the rebuild, never declared: an activated
 * ability's item borrows its source permanent's id, a trigger's is fresh with
 * the source kept in `triggerSourceId`.
 *
 * A fourth kind, `keywordTrigger`, is the ENGINE-OWNED trigger
 * of a keyword — Rebound's and Madness's reflexive cast-trigger (CR 702.88a,
 * CR 702.35a), Warp's delayed exile (CR 702.185a). No card definition declares
 * the ability, so there is no `abilityId` to name and no firing event to carry:
 * the item is its `keyword` plus the SUBJECT card the keyword acts on, and the
 * rebuild stamps the engine's marker with the rebuilt subject's instance id.
 */
/** CR 608.2h — the last known information of a stack object's DEPARTED
 *  source (`StackItem.sourceLki` / `sourceLkiPower`): the permanent as it last
 *  existed on the battlefield, which the object's resolution reads in place of
 *  the card it now is. The card itself is the entry's `source`, and the rebuild
 *  derives the snapshot from it (`departedSourceImage`): its characteristics
 *  and history are the card's, its counters the ones it left with
 *  (`countersAtLeave`). These are the facts the card in its new zone does not
 *  keep. */
export const scenarioSourceLkiValidator = v.object({
    /** CR 608.2h / 613.4 — its EFFECTIVE power, layer-folded at departure
     *  (`StackItem.sourceLkiPower`): "damage equal to its power". Absent for a
     *  source that was not a creature. */
    power: v.optional(v.number()),
    /** CR 110.5 / 120.3 / 302.6 — whether it was tapped, the damage marked on
     *  it, whether it was summoning sick. Absent means untapped, undamaged,
     *  not sick. */
    tapped: v.optional(v.boolean()),
    damageMarked: v.optional(v.number()),
    summoningSick: v.optional(v.boolean()),
});

export const scenarioStackItemValidator = v.object({
    kind: v.union(
        v.literal("spell"),
        v.literal("ability"),
        v.literal("trigger"),
        v.literal("keywordTrigger")
    ),
    /** The SPELL's card name, or — for an `ability` or a `trigger` — the
     *  presented name of the SOURCE permanent whose ability it is, or — for a
     *  `keywordTrigger` — the name of the card whose keyword it is. */
    name: v.string(),
    /** `kind: "keywordTrigger"` only, and REQUIRED there — which keyword's
     *  engine-owned trigger this is. A closed list: a keyword not named here
     *  has no rebuild, and its item is refused by `lowerStack` by name. */
    keyword: v.optional(
        v.union(v.literal("rebound"), v.literal("madness"), v.literal("warp"))
    ),
    /** `kind: "keywordTrigger"` only, and REQUIRED there — the card the
     *  keyword acts on, in the zone `KEYWORD_TRIGGER_SUBJECT_ZONE` fixes for
     *  it (never the stack). */
    subject: v.optional(scenarioObjectRefValidator),
    /** CR 601.2 / 602.1 — the caster / activator (`StackItem.castById`). Not
     *  necessarily the source's controller: "any player may activate"
     *  (CR 113.3c). */
    controller: v.union(v.literal("me"), v.literal("opp")),
    /** `kind: "ability"` / `"trigger"` only — whose battlefield holds the
     *  SOURCE permanent. Omitted means `controller`, the ordinary case; for a
     *  trigger the two differ whenever an opponent's permanent watches YOUR
     *  board (CR 603.2 — the ability's controller is its source's). */
    sourceSeat: v.optional(v.union(v.literal("me"), v.literal("opp"))),
    /** `kind: "trigger"` only — a SOURCE that is a spell on the stack rather
     *  than a permanent: a cast trigger that functions only while its spell is
     *  on the stack (CR 702.85a cascade, any "when you cast this
     *  spell"), named by its index in `stack`. The index points LOWER than the
     *  entry's own (CR 405.1 — the trigger is put on the stack above its
     *  spell), and the entry then carries neither `sourceSeat` nor
     *  `sourceNth`. `name` is the spell's presented name. */
    source: v.optional(
        v.union(
            v.object({ zone: v.literal("stack"), index: v.number() }),
            /** `kind: "trigger"` or `"ability"` — CR 603.10a / 608.2h, a
             *  DEPARTED source: a leaves-the-battlefield trigger ("when this
             *  dies", modular, persist), or an ability or trigger still on the
             *  stack after its source was sacrificed, destroyed or exiled,
             *  whose source is now the card in a graveyard or in exile, named
             *  by its seat and `nth` among the same-named cards there (`name`
             *  is the card's). Never a hidden zone, never a face-down exiled
             *  card (CR 406.3), never a token that ceased to exist
             *  (CR 111.7): the spec has no name to give any of them. */
            v.object({
                zone: v.union(v.literal("graveyard"), v.literal("exile")),
                seat: v.union(v.literal("me"), v.literal("opp")),
                nth: v.optional(v.number()),
            })
        )
    ),
    /** With a departed `source` only — CR 608.2h, the source's LAST KNOWN
     *  INFORMATION as it last existed on the battlefield
     *  (`StackItem.sourceLki`), present exactly when the source left AFTER the
     *  object was put on the stack. See `scenarioSourceLkiValidator`. */
    sourceLki: v.optional(scenarioSourceLkiValidator),
    /** REQUIRED for `kind: "ability"` and for `kind: "trigger"`, and rejected
     *  for a `spell` — the ability's id on the source's definition
     *  (`StackItem.abilityId` / `StackItem.triggeredAbilityId`). */
    abilityId: v.optional(v.string()),
    /** `kind: "trigger"` only, and REQUIRED there — the event the ability
     *  triggered on (CR 603.2), which its resolution reads. See
     *  `scenarioTriggerEventValidator`. */
    event: v.optional(scenarioTriggerEventValidator),
    /** CR 601.2c — the announced targets, in ANNOUNCEMENT ORDER. The index is
     *  load-bearing (`illegalTargetSlots`, `{ target: N }` in an Effect
     *  Script), so this is a full list and never the journal's "at most one". */
    targets: v.optional(v.array(scenarioStackTargetValidator)),
    /** CR 107.3 / 601.2b — the value chosen for X (`StackItem.chosenX`). */
    x: v.optional(v.number()),
    /** CR 601.2 / 307.1 / 117.1a (issue #2473) — the ANNOUNCEMENT-time snapshot
     *  "a sorcery could not have been cast right now". Absent means the cast
     *  WAS at sorcery timing, the engine's own convention.
     *
     *  Lowered rather than re-derived, which is the whole reason the engine
     *  snapshots it: the board a targeted cast COMMITS on is not the board it
     *  was announced on, so recomputing it from the rebuilt position answers a
     *  different question. And it cannot simply be reported as residue — every
     *  instant cast into a response window carries it, so a residue rule that
     *  refused it would refuse exactly the class this field exists for. */
    castOffSorceryTiming: v.optional(v.boolean()),
    /** `kind: "spell"` only — CR 601.2a Cast Provenance
     *  (`StackItem.castFromZone`), read by "if this spell was cast from …".
     *  Absent means cast from HAND, the ordinary case; the rebuild stamps it
     *  either way, as every cast commit does. */
    castFromZone: v.optional(
        v.union(
            v.literal("exile"),
            v.literal("graveyard"),
            v.literal("library"),
            v.literal("outsideGame")
        )
    ),
    /** `kind: "spell"` only — CR 601.2 / 112.2, the seat that CAST the spell
     *  when it is no longer its `controller` (`StackItem.originalCasterId`).
     *  Absent means its controller cast it. */
    originalCaster: v.optional(seatValidator),
    /** `kind: "spell"` only — CR 601.2b, the FLAG-SHAPED cast-mode markers
     *  the cast commit stamps on the item (`SCENARIO_CAST_MODE_FLAGS`, issue
     *  #10405), each read at resolution: CR 702.74a evoke's sacrifice,
     *  CR 702.109a dash's haste and return, CR 702.185a warp's exile,
     *  CR 702.176a impending's time counters and "not a creature", CR 702.96a
     *  overload's text change. Absent means the mode was not announced; only
     *  `true` is ever lowered. */
    evoked: v.optional(v.boolean()),
    dashed: v.optional(v.boolean()),
    warped: v.optional(v.boolean()),
    impended: v.optional(v.boolean()),
    overloaded: v.optional(v.boolean()),
    /** `kind: "spell"` only — CR 607.2q, the cards exiled to pay the spell's
     *  cost (`StackItem.castExiledCardIds`: Delve, an evoke or pitch exile, an
     *  exile additional cost), each named among the cards `cards` places in
     *  its seat's EXILE. Only cards still there are declared: the resolution
     *  counts only those (CR 607.2q). */
    castExiled: v.optional(v.array(scenarioExiledCardRefValidator)),
    /** `kind: "spell"`, `"ability"` or `"trigger"` — CR 118.8 / 608.2h, the
     *  last-known characteristics of the card or permanent given up for an
     *  additional or alternative cost (`StackItem.additionalSacrificeSnapshot`),
     *  carried as data. See `scenarioCostSnapshotValidator`. An ability carries
     *  the one its activation paid (CR 602.2b: "Sacrifice an artifact: …"),
     *  or the one its item cloned from a source that still held its spell's.
     *  A trigger carries the one its item spread from the permanent the spell
     *  became: the save codec keeps it on a stack item but not on a permanent,
     *  so the item is where it survives, and its resolution reads it there. */
    additionalSacrificeSnapshot: v.optional(scenarioCostSnapshotValidator),
    /** `kind: "ability"` only — CR 602.2b / 608.2h, the one permanent tapped
     *  to pay the activation cost (`StackItem.costTapped`, CR 702.184a:
     *  station's "the tapped creature's power"). See
     *  `scenarioCostTappedValidator`. */
    costTapped: v.optional(scenarioCostTappedValidator),
    /** `kind: "spell"` only — CR 702.34a / 702.133a / 614.1a, the
     *  stack-departure records (`SCENARIO_SPELL_DEPARTURE_FLAGS`): a spell
     *  cast with flashback or jump-start is exiled whenever it would leave
     *  the stack, and a card already cast once from its graveyard keeps the
     *  record of it. Absent means the spell leaves the stack the ordinary
     *  way; only `true` is ever lowered. */
    exileAnyTimeLeavesStack: v.optional(v.boolean()),
    exileOnResolve: v.optional(v.boolean()),
    castSpellInGraveyard: v.optional(v.boolean()),
    foretold: v.optional(v.boolean()),
    /** `kind: "spell"` only — the bare-boolean cast riders
     *  (`SCENARIO_SPELL_RIDER_FLAGS`) the cast commit stamps and the
     *  resolution or a counter reads: CR 702.27a buyback, CR 702.88a rebound,
     *  CR 106.6 the two mana riders. Only `true` is ever lowered. */
    buybackPaid: v.optional(v.boolean()),
    reboundFromHand: v.optional(v.boolean()),
    dynamicCantBeCountered: v.optional(v.boolean()),
    dynamicHasteFromMana: v.optional(v.boolean()),
    /** `kind: "spell"` only — CR 702.62a, the seat that cast this creature
     *  spell with suspend: it gains haste while that seat controls it
     *  (`StackItem.hasteWhileControlledBy`). */
    hasteWhileControlledBy: v.optional(seatValidator),
    /** `kind: "spell"` only — CR 608.2 / ADR 0037, the seat that answers the
     *  spell's resolution choices when it is not the caster (a controlled
     *  cast, `StackItem.actingPlayerId`). */
    actingPlayer: v.optional(seatValidator),
    /** `kind: "spell"` only — CR 601.2h / 107.3, the points of a restricted X
     *  left for mana to pay at commit (`StackItem.restrictedXManaOwed`). */
    restrictedXManaOwed: v.optional(v.number()),
    /** `kind: "spell"` only — CR 702.47c, the printed card ids whose rules
     *  text a splice added to the spell, in the order it runs
     *  (`StackItem.splicedCardIds`). The revealed card is not read again
     *  (CR 702.47a), so the ids are the whole fact. */
    splicedCardIds: v.optional(v.array(v.string())),
    /** `kind: "spell"` only — CR 601.2d, the division announced among the
     *  targets, one amount per entry of `targets`, index-aligned
     *  (`StackItem.targetAmounts`, keyed there by target). `0` is a target
     *  the record gives nothing, which the resolution reads as `0`. */
    targetAmounts: v.optional(v.array(v.number())),
    /** `kind: "spell"` only — CR 702.34a, the flashback cost an effect gave
     *  the card while it was in the graveyard it was cast from
     *  (`CardInstanceState.grantedFlashback`): the cast leaves it on the
     *  spell, and it rides the card into the next zone. Opaque, the engine's
     *  own cost shape. */
    grantedFlashback: v.optional(v.any()),
    /** `kind: "spell"` only — CR 702.33, how many times each Kicker cost was
     *  paid, keyed by `KickerCost.id` (`StackItem.kickerPayments`), and its
     *  sibling record for the paid additional costs that do not make the
     *  spell kicked (CR 702.33d, `unkickedCostPayments`). Read at resolution
     *  ("if this spell was kicked") and inherited by the permanent it
     *  becomes. An ability or a trigger is not cast: its item carries its
     *  source's records, which the source's own `cards` entry declares. */
    kickerPayments: v.optional(v.record(v.string(), v.number())),
    unkickedCostPayments: v.optional(v.record(v.string(), v.number())),
    /** CR 601.2h / 602.2b — the type and amount of mana spent to pay
     *  a spell's or an activated ability's cost (`StackItem.notedManaSpent`),
     *  read at resolution ("note the type of mana spent") and kept by the
     *  permanent a spell becomes. A cast trigger carries its spell's, as the
     *  spread of it (CR 702.85a). */
    notedManaSpent: v.optional(v.record(v.string(), v.number())),
    /** CR 700.2a / 700.2b — the modes chosen as the spell, ability or trigger
     *  was put on the stack, one id per mode instance in execution order
     *  (`StackItem.chosenModeIds`), and the targets each instance owns
     *  (`modeTargetCounts`, written when more than one instance was chosen).
     *  Each instance's body runs at resolution in place of the object's own. */
    chosenModeIds: v.optional(v.array(v.string())),
    modeTargetCounts: v.optional(v.array(v.number())),
    /** `nth` for the ability's SOURCE permanent, read exactly as a target's is:
     *  the 0-based position among same-named permanents on `sourceSeat`'s
     *  battlefield. Omitted means 0. */
    sourceNth: v.optional(v.number()),
    /** CR 608.2 (issue #5525) — the TOP object only: its resolution
     *  is suspended on a Pending Choice. The rebuild seeds the checkpoint and
     *  RESUMES the resolution, so the checkpointed step re-raises the same
     *  choice against the rebuilt board; the choice itself is never declared.
     *  See `scenarioResolutionCheckpointValidator`. */
    resolution: v.optional(scenarioResolutionCheckpointValidator),
});

/** One seat's slice of the turn-history block (issue #12463): the per-turn
 *  ledgers of what already HAPPENED this turn that carry no instance id —
 *  plain counts, a colour list, a per-type record — named exactly as the
 *  engine fields they lower (`PlayerState.*`, and `GameState.
 *  lifeLostThisTurn`'s entry for this seat). */
export const scenarioSeatTurnHistoryValidator = v.object({
    // CR 601.2i / 205.3 — the card and subtypes of each spell this seat cast
    // this turn, in cast order.
    spellRecordsCastThisTurn: v.optional(
        v.array(v.object({ cardId: v.string(), subtypes: v.array(v.string()) }))
    ),
    // CR 601.2i / 202.2 — the colours of each spell this seat cast this turn,
    // one entry per spell, `[]` for a colourless one. The `Color` union
    // spelled out, as `scenarioAnimationValidator` does.
    spellColorsCastThisTurn: v.optional(
        v.array(
            v.array(
                v.union(
                    v.literal("W"),
                    v.literal("U"),
                    v.literal("B"),
                    v.literal("R"),
                    v.literal("G"),
                    v.literal("C")
                )
            )
        )
    ),
    // CR 601.2i / 205.2b — spells this seat cast this turn, per card type:
    // one optional count per member of the `CardType` union.
    spellTypesCastThisTurn: v.optional(
        v.object({
            Creature: v.optional(v.number()),
            Planeswalker: v.optional(v.number()),
            Instant: v.optional(v.number()),
            Sorcery: v.optional(v.number()),
            Artifact: v.optional(v.number()),
            Enchantment: v.optional(v.number()),
            Land: v.optional(v.number()),
            Battle: v.optional(v.number()),
            Kindred: v.optional(v.number()),
        })
    ),
    // CR 119.3 — life this seat lost this turn.
    lifeLostThisTurn: v.optional(v.number()),
    // CR 700.4 — nontoken creatures put into this seat's graveyard from the
    // battlefield this turn.
    nontokenCreaturesToGraveyardThisTurn: v.optional(v.number()),
    // CR 700.4 + 603.10a — creatures (tokens included) that died under this
    // seat's control this turn.
    creaturesDiedUnderControlThisTurn: v.optional(v.number()),
    creaturesExiledUnderControlThisTurn: v.optional(v.number()),
    // CR 400.7 — cards that left this seat's graveyard this turn.
    leftGraveyardThisTurn: v.optional(v.number()),
    // CR 404.1 — cards put into this seat's graveyard this turn, from any
    // zone, those that have since left included.
    cardsPutIntoGraveyardThisTurn: v.optional(v.number()),
    // CR 701.9a — cards this seat discarded this turn, cycled ones included.
    cardsDiscardedThisTurn: v.optional(v.number()),
    // CR 701.21a / 400.7 — the last known types and subtypes of each
    // permanent this seat sacrificed this turn.
    sacrificedThisTurn: v.optional(
        v.array(
            v.object({
                types: v.array(scenarioCardTypeValidator),
                subtypes: v.array(v.string()),
            })
        )
    ),
    // CR 603.6a — the permanents that entered under this seat's control this
    // turn, one row per type line they entered with.
    enteredUnderControlThisTurn: v.optional(
        v.array(
            v.object({
                types: v.array(scenarioCardTypeValidator),
                subtypes: v.array(v.string()),
                count: v.number(),
            })
        )
    ),
    // CR 702.6a — Equip abilities this seat activated this turn.
    equipActivationsThisTurn: v.optional(v.number()),
    // CR 702.185c — spells this seat cast for their warp cost this turn.
    spellsWarpedThisTurn: v.optional(v.number()),
    // CR 700.14 — mana this seat spent to cast spells this turn (expend).
    manaSpentOnSpellsThisTurn: v.optional(v.number()),
    // CR 704.5b — this seat attempted to draw from an empty library since
    // state-based actions were last checked (a choice pending inside the
    // resolution that drew it); the next SBA check reads it.
    hasDrawnFromEmpty: v.optional(v.boolean()),
    // Issue #12471 — the keywords this seat has until end of turn, in the
    // engine's own strings, cleared at cleanup with the turn:
    // hexproof on a player (CR 702.11c),
    // shroud on a player (CR 702.18a).
    keywordsUntilEndOfTurn: v.optional(v.array(v.string())),
});

/** The turn-history block (issue #12463): both seats' slices plus the one
 *  game-level turn stamp of the family. */
export const scenarioTurnHistoryValidator = v.object({
    me: v.optional(scenarioSeatTurnHistoryValidator),
    opp: v.optional(scenarioSeatTurnHistoryValidator),
    // CR 702.179d — the turn on which the inherent speed trigger last
    // triggered ("only once each turn"), compared against `turn`.
    speedTriggeredOnTurn: v.optional(v.number()),
    // CR 601.2i / 105.2 — the colours of the spell most recently cast this
    // turn, by either seat, `[]` for a colourless one. The `Color` union
    // spelled out, as the seat's `spellColorsCastThisTurn` does.
    lastSpellCastColors: v.optional(
        v.array(
            v.union(
                v.literal("W"),
                v.literal("U"),
                v.literal("B"),
                v.literal("R"),
                v.literal("G"),
                v.literal("C")
            )
        )
    ),
});

export const scenarioSpecValidator = v.object({
    cards: v.array(scenarioCardValidator),
    phase: v.optional(v.string()),
    landCount: v.optional(v.number()),
    libraryCount: v.optional(v.number()),
    // CR 400.2 (issue #3452, PRD #3397) — how many cards a seat holds whose
    // IDENTITY is not known. The hand is a hidden zone, so a position captured
    // from a Bot's own view (`lowerDecision`, `gre/ai/verdicts/lowering.ts`)
    // has an opposing hand the capture can count but cannot name — and a spec
    // names cards BY NAME. Before this field those cards were dropped, so
    // every lowered verdict was judged on a board where that seat held an
    // EMPTY hand and the evaluation's `hand` term read low by exactly the
    // cards it lost.
    //
    // The rebuild seeds opaque placeholders (`PLACEHOLDER_CARD_ID`), the same
    // instances the Bot's search held at its ROOT — not filler: unlike
    // `libraryCount`'s basics a placeholder resolves to no `CardDefinition`,
    // so it is never castable, never targetable, and it values exactly as the
    // root position valued it. (Deeper in the search an informed opponent
    // model replaces a hidden hand with sampled REAL identities every
    // iteration — `determinize` — so this is a claim about the position being
    // lowered, not about every leaf the search reached from it.)
    //
    // A live game cannot hold one: see `assertLoadableIntoLiveGame`.
    // ADDED to whatever `cards` places in the same hand, following
    // `libraryCount`'s seed-before-placement ordering.
    hiddenHand: v.optional(
        v.object({
            me: v.optional(v.number()),
            opp: v.optional(v.number()),
        })
    ),
    // CR 701.23a — the seats whose library is EXACTLY their named
    // `zone: "library"` entries: no filler basics, no base deck.
    namedLibrary: seatFlagsValidator,
    turn: v.optional(v.number()),
    markLastDrawn: v.optional(v.boolean()),
    rngSeed: v.optional(v.number()),
    poison: v.optional(
        v.object({
            me: v.optional(v.number()),
            opp: v.optional(v.number()),
        })
    ),
    // CR 702.179b — seed a seat's speed; absent leaves that player with none.
    speed: v.optional(
        v.object({
            me: v.optional(v.number()),
            opp: v.optional(v.number()),
        })
    ),
    // CR 702.195b — seed an enduring story on a seat; absent leaves that
    // player without one.
    enduringStory: v.optional(
        v.object({
            me: v.optional(v.boolean()),
            opp: v.optional(v.boolean()),
        })
    ),
    // CR 119.1 (issue #2147) — seed starting life totals, so a saved scenario
    // can pin a life-dependent decision (chump-block vs. race, burn the
    // creature vs. the face, a lethal check) instead of opening at the
    // default. Mirrors `poison`'s per-seat, both-optional shape exactly.
    life: v.optional(
        v.object({
            me: v.optional(v.number()),
            opp: v.optional(v.number()),
        })
    ),
    // CR 122.1 (issue #1969) — seed experience counters, so a saved scenario
    // can start at the SCALING state a "for each experience counter you have"
    // card reads. Mirrors `debugSetupScenario`'s matching arg
    // (`convex/game.ts`).
    experience: v.optional(
        v.object({
            me: v.optional(v.number()),
            opp: v.optional(v.number()),
        })
    ),
    // CR 107.14 — seed energy counters, so a saved scenario can start with
    // the pool an {E} cost is paid from. Mirrors `debugSetupScenario`'s
    // matching arg (`convex/game.ts`).
    energy: v.optional(
        v.object({
            me: v.optional(v.number()),
            opp: v.optional(v.number()),
        })
    ),
    // CR 305.2 (issue #3446) — land drops already spent this turn. Without it
    // every rebuild opens with the drop unused, so a MAIN-PHASE decision taken
    // after the land was played rebuilds as a position that still offers
    // "play <land>" — a different decision under the same name, which is the
    // failure the verdict quiz refuses on (PRD #3397). Mirrors `poison` /
    // `life` / `experience`'s per-seat, both-optional shape exactly.
    landsPlayed: v.optional(
        v.object({
            me: v.optional(v.number()),
            opp: v.optional(v.number()),
        })
    ),
    // CR 305.2 / 514.2 — extra land plays a RESOLVED effect granted this
    // seat for the rest of the turn (Explore, the `grantExtraLandDrops` Op),
    // summed per seat. Permanent-based grants (Exploration, Fastbond) are not
    // carried here: they are read live off the rebuilt battlefield. Without it
    // a position after Explore resolved rebuilds with one drop, and a second
    // land play the Bot was weighing is no longer a candidate.
    extraLandDropsThisTurn: v.optional(
        v.object({
            me: v.optional(v.number()),
            opp: v.optional(v.number()),
        })
    ),
    // CR 305.1 / 101.2 / 514.2 — a "can't play lands this turn" restriction
    // on this seat (Turf Wound, the `restrictLandPlay` Op). The "can't" beats
    // any extra-drop allowance, so a rebuild without it offers land plays the
    // seat did not have.
    cannotPlayLandsThisTurn: v.optional(
        v.object({
            me: v.optional(v.boolean()),
            opp: v.optional(v.boolean()),
        })
    ),
    // CR 601.2i / 702.40a / 118.9 (issue #3449, PRD #3397) — what has already
    // been CAST, the three tallies a rebuilt position otherwise opens at zero.
    // Per-seat and both-optional, the same shape as `poison`/`life`/
    // `experience`; each inner value mirrors the engine field it seeds, so the
    // spec key and `PlayerState`'s own key are the same word.
    //
    // `spellsCastThisGame` gates a COST, hence legality: Once Upon a Time's
    // free cast (CR 118.9) is offered only while the caster's lifetime tally is
    // 0, so a rebuild that opened at 0 handed the seat a free spell it had
    // already spent — a different candidate list under the same name, the one
    // failure downstream can never detect.
    spellsCastThisTurn: v.optional(
        v.object({
            me: v.optional(v.number()),
            opp: v.optional(v.number()),
        })
    ),
    spellsCastThisGame: v.optional(
        v.object({
            me: v.optional(v.number()),
            opp: v.optional(v.number()),
        })
    ),
    // CR 702.40a — Storm's own tally: spells cast by ANY player this turn,
    // `GameState.spellsCastThisTurn`. Named for the mechanic and NOT derived
    // from the per-seat pair above: the engine keeps the game-level count
    // separately (`emitSpellCastEvent` increments it even when the caster
    // matches no seat), so summing the seats would substitute a plausible
    // number for the captured one.
    stormCount: v.optional(v.number()),
    // CR 120.3a / 119.3 / 700.4 / 508.1a (issue #3453, PRD #3397) — the
    // RETROSPECTIVE per-turn tallies: what has already happened this turn that
    // a card still reads. Each is the game-level counterpart of the
    // spells-cast pair above, in the same per-seat both-optional shape where
    // the engine keys by player, and named for the `GameState` field it seeds
    // so the spec key and the engine's key are the same word.
    //
    // These gate BEHAVIOUR, not just flavour: "if you gained life this turn"
    // (CR 603.4 intervening-if — Crested Sunmare, Ocelot Pride) and
    // "equal to the damage dealt to you this turn" (Simulacrum) read a tally a
    // rebuild that opens at zero answers NO to, so the rebuilt position poses
    // a different question than the one that was judged.
    damageDealtToPlayerThisTurn: v.optional(
        v.object({
            me: v.optional(v.number()),
            opp: v.optional(v.number()),
        })
    ),
    // CR 120.3a narrowed to ARTIFACT sources — the same tally Reverse
    // Polarity's "twice the damage dealt to you so far this turn by artifacts"
    // reads. Its own field rather than a share of the one above, because the
    // engine tallies the two separately and no ratio between them is derivable.
    artifactDamageToPlayerThisTurn: v.optional(
        v.object({
            me: v.optional(v.number()),
            opp: v.optional(v.number()),
        })
    ),
    // CR 119.3 — life GAINED this turn (the tally, not the life total), after
    // the CR 614 replacement layer, so a gain replaced away never counts.
    lifeGainedThisTurn: v.optional(
        v.object({
            me: v.optional(v.number()),
            opp: v.optional(v.number()),
        })
    ),
    // CR 700.4 — creatures that have DIED this turn, any controller
    // (Scavenging Ghoul). Game-level and a single number, exactly as the
    // engine holds it.
    deathsThisTurn: v.optional(v.number()),
    permanentsToGraveyardThisTurn: v.optional(v.number()),
    // CR 508.1a / 506.3 — whether ANY player has declared an attacker this
    // turn, read by "if no creatures attacked this turn" intervening-ifs
    // (CR 603.4, Keldon Twilight). A boolean rather than a scan of the
    // per-creature flags, because a creature that attacked and then died is on
    // no battlefield to scan (see `GameState.creatureAttackedThisTurn`).
    creatureAttackedThisTurn: v.optional(v.boolean()),
    // CR 508.1c (issue #3450, PRD #3397) — Arboria's per-seat turn history:
    // whether a seat cast a spell or put a nontoken permanent onto the
    // battlefield during its CURRENT turn, and the frozen value from its last
    // completed turn. The last-turn flag gates ATTACK LEGALITY: with an
    // Arboria on the battlefield a player who took no qualifying action last
    // turn cannot be attacked, so a rebuild that forgets it enumerates attacks
    // the Bot never had. Per-seat and both-optional, the `poison`/`life`
    // shape; each key is the `PlayerState` field's own word, the naming the
    // spells-cast pair already follows (issue #3449).
    qualifyingActionThisTurn: v.optional(
        v.object({
            me: v.optional(v.boolean()),
            opp: v.optional(v.boolean()),
        })
    ),
    qualifyingActionLastTurn: v.optional(
        v.object({
            me: v.optional(v.boolean()),
            opp: v.optional(v.boolean()),
        })
    ),
    // CR 500.1 / 500.7 (issue #3450) — turns THIS SEAT has taken. NOT a
    // rescaling of `turn`, the global sequence number lowered separately:
    // `turn` advances on every turn while this advances only for the new
    // active player, so in normal two-player play it runs at roughly HALF of
    // `turn`, and extra turns (CR 500.7) and skipped turns (CR 614.10) pull
    // the two apart further. A card reading "the number of turns you've
    // taken" reads this one.
    turnsTaken: v.optional(
        v.object({
            me: v.optional(v.number()),
            opp: v.optional(v.number()),
        })
    ),
    // CR 103.5 — mulligans the seat has taken, a fact of an OPENING-HAND
    // question (`gre/ai/playbook/mulligan.ts`). See the type's own note.
    mulligansTaken: v.optional(
        v.object({
            me: v.optional(v.number()),
            opp: v.optional(v.number()),
        })
    ),
    // Revolt, an ability word (CR 207.2c — ability words have no rules meaning
    // of their own and no Comprehensive Rules entry of their own): true when a
    // permanent this seat controlled left the battlefield this turn
    // (`PlayerState.permanentYouControlledLeftThisTurn`). Named for the
    // MECHANIC rather than the engine field, the precedent `stormCount` set,
    // because the engine name is a sentence. It gates a cost and a mode —
    // Fatal Push kills a mana-value-4 creature only with it on — so a rebuild
    // that zeroes it changes which creature the spell KILLS on resolution.
    // Not what it may be pointed AT: the card's `targetRequirement` is a
    // plain `Creature`, and the flag moves the destroy threshold (2 -> 4)
    // inside `resolve()`.
    revolt: v.optional(
        v.object({
            me: v.optional(v.boolean()),
            opp: v.optional(v.boolean()),
        })
    ),
    // Landfall, an ability word (CR 207.2c): true when a land entered the
    // battlefield under this seat's control this turn, even one that has
    // since left (`PlayerState.landEnteredUnderYourControlThisTurn`). Named
    // for the MECHANIC like `revolt`. It picks a BRANCH, not a target: the
    // `landEnteredThisTurn` predicate moves Searing Blaze from 1 damage to 3,
    // so a rebuild that zeroes it changes what the spell DOES.
    landfall: v.optional(
        v.object({
            me: v.optional(v.boolean()),
            opp: v.optional(v.boolean()),
        })
    ),
    // Issue #12463 — the per-turn history ledgers a spell cast, a life loss, a
    // death, a graveyard departure, an Equip activation or a speed trigger
    // leaves for the rest of the turn: a second-spell or colour-cast
    // condition, an expend trigger, "each opponent who lost life this turn".
    // One block, per seat, in the engine's own field names; omitted means
    // nothing happened (the builder clears every field of it).
    turnHistory: v.optional(scenarioTurnHistoryValidator),
    // CR 102.1 / 117.1 (issue #3454) — the TURN HOLDER and the PRIORITY
    // holder, the two facts that decide WHICH decision a rebuilt position
    // poses. Without them every position captured with priority on the
    // opponent's turn rebuilds as the judged seat's own turn, offering the
    // sorcery-speed moves it did not have (CR 307.1) — a different question
    // under the same name, which is why the verdict quiz used to REFUSE that
    // whole class outright (`src/lib/ai/verdict-quiz.ts`, PRD #3397).
    //
    // Both default to today's behaviour: no `activePlayer` leaves the base
    // state's turn holder untouched, and no `priority` gives priority to
    // whoever ends up active.
    activePlayer: v.optional(v.union(v.literal("me"), v.literal("opp"))),
    priority: v.optional(v.union(v.literal("me"), v.literal("opp"))),
    // CR 103.1 — the starting player (the seat on the play); see the type's
    // own note.
    startingPlayer: v.optional(v.union(v.literal("me"), v.literal("opp"))),
    // CR 724.1 (issue #8446) — an ACTIVE Turn Control: `controller` makes
    // every decision of `controlled` for the turn in progress.
    turnControl: v.optional(
        v.object({
            controlled: v.union(v.literal("me"), v.literal("opp")),
            controller: v.union(v.literal("me"), v.literal("opp")),
        })
    ),
    // CR 117.4 — consecutive passes are what END something (a resolution, a
    // step). A position captured with one pass already banked rebuilds as a
    // fresh priority round without this, which is a different decision
    // whenever passing is the move under judgement. Default 0.
    //
    // Deliberately unvalidated beyond "a number": COHERENCE is the caller's
    // job, as it already is for `phase` (a spec may name DECLARE_BLOCKERS with
    // no attackers). `specFromState` only ever lowers a count a live game
    // reached, and the builder has no way to know what a hand-written 2 was
    // meant to mean — rejecting it would be guessing, so it is placed as
    // written and the position it makes is the author's.
    passCount: v.optional(v.number()),
    // CR 508.1 / 509.1 (issue #3458, PRD #3397) — a combat that has already
    // been DECLARED. Without it `buildStateFromScenario` could seed only an
    // EMPTY, unconfirmed `DECLARE_ATTACKERS` object, so every position taken
    // after attackers were declared rebuilt as an undeclared attack step: the
    // rebuild offered fresh `attack:` moves the seat no longer had and dropped
    // the block it owed. The verdict quiz refuses on exactly that mismatch, so
    // no blocking decision, no combat trick and no post-declaration response
    // could be judged (measured: declared combat is dropped in 19.8% of Bot
    // decisions, the largest board-level gap after `activePlayer`).
    //
    // The declaration is SEEDED, not replayed. Re-running the engine's own
    // `declare-attackers` move over a captured board would re-fire every
    // attack trigger on a board that already carries their consequences (the
    // counters they put, the taps they made) — the blade suite's
    // `declare-attackers` setup step walks a PRE-attack board forward, which
    // is a different job (ADR 0070 §4). What the builder does instead is route
    // the seeding through the engine's own combat primitives (`markAttacking`,
    // `recordAttackerDeclared`, `markDeclaredBlockers`,
    // `recordBlockedAttackers`), so no half-attacking permanent can be built
    // by hand here (issue #1195's class).
    //
    // Names are PRESENTED card names, exactly as `attachedTo` names a host,
    // and a repeated name names a second instance: attackers come from the
    // active player's battlefield (CR 508.1a), blockers from the defending
    // player's (CR 509.1a), so neither needs an owner.
    combat: v.optional(
        v.object({
            // CR 508.1a/508.1k — the creatures attacking right now.
            attackers: v.optional(v.array(scenarioCombatantRefValidator)),
            // CR 508.1 — whether the declaration is locked in. The block
            // window only opens for a CONFIRMED attack (`decidingPlayer`).
            confirmed: v.optional(v.boolean()),
            // CR 509.1a/509.1g — one entry per BLOCKING creature (a repeated
            // `blocker` name is a second instance of that card), each naming
            // the attackers it blocks as INDEXES into `attackers`. Indexes,
            // not names, because two identical creatures attacking is ordinary
            // and a name could not say which one a blocker was declared
            // against — the one edge in this spec with no name to be exact
            // with.
            blockers: v.optional(
                v.array(
                    v.object({
                        blocker: scenarioCombatantRefValidator,
                        blocking: v.array(v.number()),
                    })
                )
            ),
            blockersConfirmed: v.optional(v.boolean()),
            // CR 508.1b — the attackers declared against a planeswalker or a
            // battle rather than a player. `attacker` indexes the attacker
            // SLOTS, as `blocking` does; `target` is the attacked permanent's
            // presented name on the defending player's battlefield and `nth`
            // its position among the same-named permanents there (omitted
            // means 0). Not consumed: two attackers can attack one
            // planeswalker. An attacker with no entry attacks the player.
            attackTargets: v.optional(
                v.array(
                    v.object({
                        attacker: v.number(),
                        target: v.string(),
                        nth: v.optional(v.number()),
                    })
                )
            ),
            // CR 506.4 / 400.7 (issue #10120) — the combat-record slots of
            // combatants that LEFT THE BATTLEFIELD during this combat. The
            // engine keeps such a slot under a tombstone id no object answers
            // to (`retireDepartingCombatant`, issue #6333), because the
            // combat's HISTORY outlives the creature: an attacker whose
            // blocker died stays blocked (CR 509.1h), and attackers WERE
            // declared (CR 508.8) even once every one of them is dead. A name
            // list cannot say that — the creature is on no battlefield — so
            // every decision between a combat death and the end of combat
            // used to be refused.
            //
            // `slot` is the departed attacker's position among the attacker
            // SLOTS: the rebuilt `attackerIds` is `attackers`, in order, with
            // each departed slot inserted at its own index — and that list is
            // what every `blocking` index, live or departed, points into. A
            // departed BLOCKER carries no slot: the assignment record is
            // keyed, not ordered.
            //
            // `now` says where the CARD that was the combatant sits today, in
            // the vocabulary a trigger event names an object with. It is what
            // rebuilds the last-known lookup by the card's own id (CR 608.2h —
            // "the player it was attacking", "blocking or blocked by it").
            // Omitted for an object nothing can ask about by id: a token that
            // has ceased to exist (CR 111.7). The rebuilt slot is NEVER the
            // card's id, wherever the card is — one back on the battlefield
            // is a new object in no slot at all (CR 400.7).
            departed: v.optional(
                v.object({
                    attackers: v.optional(
                        v.array(
                            v.object({
                                slot: v.number(),
                                now: v.optional(scenarioZoneObjectRefValidator),
                            })
                        )
                    ),
                    blockers: v.optional(
                        v.array(
                            v.object({
                                blocking: v.array(v.number()),
                                now: v.optional(scenarioZoneObjectRefValidator),
                            })
                        )
                    ),
                })
            ),
            // CR 508.1g / 701.43a — the attackers whose controller chose to
            // pay the optional exert cost, as attacker SLOTS. The choice is a
            // toggle while the declaration is open and the record of what was
            // paid once it is confirmed.
            exerted: v.optional(v.array(v.number())),
            // CR 508.1g / 702.154a — the optional enlist costs chosen: the
            // attacker by SLOT, the creature it taps by name on the active
            // player's battlefield.
            enlists: v.optional(
                v.array(
                    v.object({
                        attacker: v.number(),
                        enlisted: scenarioCombatantRefValidator,
                    })
                )
            ),
            // CR 509.1a — the creature the defending player has selected as a
            // blocker and not yet assigned to an attacker.
            pendingBlocker: v.optional(scenarioCombatantRefValidator),
            // CR 508.1g / 508.1h — an attack cost the declaration is parked on.
            // What is owed is DERIVED from the board by the engine's own
            // charge (`beginAttackManaTax`, `attackSacrificeTaxSelection`);
            // the spec carries only what the player has done towards it: the
            // mana sources tapped (CR 601.2g) or the lands picked to
            // sacrifice (CR 701.21a), on the attacking player's battlefield.
            attackTax: v.optional(
                v.object({
                    mana: v.optional(
                        v.object({
                            tapped: v.array(scenarioCombatantRefValidator),
                        })
                    ),
                    sacrifice: v.optional(
                        v.object({
                            picked: v.array(scenarioCombatantRefValidator),
                        })
                    ),
                })
            ),
            // CR 702.22c — the attacking bands, each a list of attacker SLOTS.
            bands: v.optional(v.array(v.array(v.number()))),
            // CR 510.1 — a combat damage assignment still OPEN: each source by
            // its place in the combat, who assigns it (CR 702.22j-k) and how
            // it divides its damage so far; the seats that have confirmed
            // their share. Once the damage is dealt there is nothing to carry.
            damage: v.optional(
                v.object({
                    assignments: v.array(
                        v.object({
                            source: scenarioCombatSideValidator,
                            assigner: v.optional(
                                v.union(v.literal("me"), v.literal("opp"))
                            ),
                            split: v.optional(
                                v.array(
                                    v.object({
                                        to: scenarioDamageRecipientValidator,
                                        amount: v.number(),
                                    })
                                )
                            ),
                        })
                    ),
                    confirmedBy: v.optional(
                        v.array(v.union(v.literal("me"), v.literal("opp")))
                    ),
                })
            ),
            // CR 506.4 / 508.4 — creatures that have ATTACKED or BLOCKED this
            // turn, the COMPLETE list including the ones currently in the
            // declaration above. The per-card flags outlive the combat object
            // (Erg Raiders, Whirling Dervish) and are not implied by it: a
            // creature put onto the battlefield attacking is "attacking" but
            // per CR 508.4 never "attacked".
            //
            // PER-SEAT, the shape `poison` / `life` / `landsPlayed` already
            // have, and for a reason the declaration above does not need: a
            // declared attacker is the active player's by CR 508.1a and a
            // blocker the defender's by CR 509.1a, so those two lists have one
            // battlefield each to search. These do not — both seats can have a
            // Grizzly Bears that attacked this turn, and a flat list could not
            // say whose.
            attackedThisTurn: v.optional(
                v.object({
                    me: v.optional(v.array(scenarioCombatantRefValidator)),
                    opp: v.optional(v.array(scenarioCombatantRefValidator)),
                })
            ),
            blockedThisTurn: v.optional(
                v.object({
                    me: v.optional(v.array(scenarioCombatantRefValidator)),
                    opp: v.optional(v.array(scenarioCombatantRefValidator)),
                })
            ),
        })
    ),
    // CR 106.4 / 106.6 (issue #3460, PRD #3397) — FLOATING MANA: the unspent
    // pool each seat holds right now, and the restricted half of it. Mana
    // decides what is castable THIS INSTANT, so a rebuild that opens with an
    // empty pool drops every move the floating mana could pay for — the
    // candidate-list mismatch the verdict quiz refuses on, and in the case
    // where the two lists happen to match anyway, a verdict filed on a board
    // several mana poorer than the one that was judged. It fires on exactly
    // the decisions worth judging: mid-turn, after tapping out.
    //
    // Keyed by the engine's own colour keys (`PlayerState.manaPool`) with the
    // zero entries omitted — a dynamic-key record, the shape a card's
    // `counters` already has.
    manaPool: v.optional(
        v.object({
            me: v.optional(scenarioManaPoolValidator),
            opp: v.optional(scenarioManaPoolValidator),
        })
    ),
    // CR 106.6 — mana carrying a SPEND RESTRICTION (Metamorphosis, Mishra's
    // Workshop, a cumulative-upkeep payment), which the engine keeps in a
    // parallel pool because the restriction is enforced at payment time
    // (`payManaCostForSpell`) and the fungible record above has nowhere to put
    // it. One entry per unit, the shape `scenarioRestrictedManaValidator`
    // documents.
    restrictedMana: v.optional(
        v.object({
            me: v.optional(v.array(scenarioRestrictedManaValidator)),
            opp: v.optional(v.array(scenarioRestrictedManaValidator)),
        })
    ),
    // CR 601.3b — the cast-timing flash grants in force (Teferi, Time
    // Raveler's +1), one entry per grant, the shape
    // `scenarioCastTimingFlashGrantValidator` documents. Omitted means none.
    castTimingFlashGrants: v.optional(
        v.array(scenarioCastTimingFlashGrantValidator)
    ),
    // CR 113.1b — the activated abilities granted to a player until a
    // duration (Channel), the shape `scenarioGrantedAbilityValidator`
    // documents. Omitted means none.
    grantedAbilities: v.optional(v.array(scenarioGrantedAbilityValidator)),
    // CR 114.2 — the emblems in each seat's command zone, in the order they
    // were created, the shape `scenarioEmblemValidator` documents. Omitted
    // means none.
    emblems: v.optional(v.array(scenarioEmblemValidator)),
    // CR 726.1 — the seat that is the monarch. Omitted means no monarch.
    monarch: v.optional(v.union(v.literal("me"), v.literal("opp"))),
    // CR 726.3 / 610.3b — how many times the crown has changed hands this
    // game, the count an "until an opponent becomes the monarch" exile
    // measures its event against. Omitted means 0.
    monarchCrownings: v.optional(v.number()),
    // CR 726.3 / 610.3 — the "until an opponent becomes the monarch" watches
    // in force (Palace Jailer), the shape
    // `scenarioMonarchReturnWatchValidator` documents. Omitted means none.
    monarchReturnWatch: v.optional(
        v.array(scenarioMonarchReturnWatchValidator)
    ),
    ...scenarioPlayerRestrictionFields,
    ...scenarioClientAutomationFields,
    ...scenarioCastPermissionFields,
    // CR 732.1 — the game's day/night designation. Omitted means neither.
    dayNight: v.optional(v.union(v.literal("day"), v.literal("night"))),
    // CR 702.131c — the seats that have the city's blessing. Omitted means
    // neither.
    cityBlessing: v.optional(
        v.object({
            me: v.optional(v.boolean()),
            opp: v.optional(v.boolean()),
        })
    ),
    // CR 610.3 / 603.7a (issue #12466) — the exile-and-return records in
    // force, in the engine's order, the shape `scenarioExileHeldValidator`
    // documents. Omitted means none.
    exileHeld: v.optional(v.array(scenarioExileHeldValidator)),
    // CR 603.7a (issue #12470) — the delayed triggered abilities waiting for
    // their event, in the engine's order, the shape
    // `scenarioDelayedTriggerValidator` documents. Omitted means none.
    delayedTriggers: v.optional(v.array(scenarioDelayedTriggerValidator)),
    // CR 603.7 / 514.2 — the seats holding a turn-scoped trigger grant (Gaze
    // of Pain's rider) this turn. Omitted means none.
    turnScopedTriggerGrants: v.optional(v.array(scenarioSeatValidator)),
    // CR 603.7 / 514.2 — the turn-scoped lifegain watches in force, the shape
    // `scenarioDamageTriggeredLifegainValidator` documents. Omitted means none.
    damageTriggeredLifegain: v.optional(
        v.array(scenarioDamageTriggeredLifegainValidator)
    ),
    // CR 615 / 614 (issue #12476) — the prevention, redirection and
    // replacement shields standing on the game, the shape
    // `scenarioDamageShieldsValidator` documents. Omitted means none.
    damageShields: v.optional(scenarioDamageShieldsValidator),
    // CR 508.1 / 509.1 — the rules about attacking and blocking standing on
    // the game, the shape `scenarioCombatRulesValidator` documents. Omitted
    // means none.
    combatRules: v.optional(scenarioCombatRulesValidator),
    // CR 500.7 / 500.8 / 504.1 / 614.10 — the extra turns and phases, the
    // skipped draw step and turns standing on the game, the shape
    // `scenarioTurnStructureValidator` documents. Omitted means none.
    turnStructure: v.optional(scenarioTurnStructureValidator),
    // CR 601.2f / 609.4b / 614.1a — the effects that change what a spell costs
    // or what mana pays for it, the shape `scenarioManaModifiersValidator`
    // documents. Omitted means none.
    manaModifiers: v.optional(scenarioManaModifiersValidator),
    // CR 611.2a / 613 (issue #3488, PRD #3397) — the Continuous Effects
    // Registry entries left behind by a spell or ability that has already
    // RESOLVED: a "+3/+3 until end of turn", a "gains flying until end of
    // turn", a "loses all abilities" with no source still on the board.
    //
    // These are precisely the entries no rebuild can re-derive. A `source`
    // entry is re-derived by `beginApplyingStaticEffects` walking the
    // battlefield, and a `counter` entry by `applyKeywordCounterGrant` over
    // the counters the spec already carries — but a `duration` or
    // `indefinite` entry's spell has LEFT, so there is nothing to walk. The
    // combat maths a captured verdict is ABOUT is computed on P/T the rebuild
    // did not have, which is why this is lowered rather than reported.
    //
    // Names, never instance ids: every rebuild reassigns them.
    continuousEffects: v.optional(v.array(scenarioContinuousEffectValidator)),
    // CR 405.1 / 601.2 / 602.2a (issue #3513, PRD #3397) — the objects IN
    // FLIGHT, bottom-up. Before this field a position with anything on the
    // stack could not be written down at all, so the whole class of RESPONSE
    // decisions — the Bot holding priority over its own spell, or answering
    // the opponent's — had to be reached by REPLAYING the moves that got
    // there (the issue #3480 stack journal, retired by issue #3514), whose
    // recorder saw only one seat's moves and therefore missed essentially
    // every live response window
    // (`docs/findings/3480-human-moves-never-reach-the-stack-journal.md`).
    //
    // DECLARED, not inverted (ADR 0127). This is not the stack INVERSION the
    // journal rejects — deriving the board as it stood BEFORE the spell was
    // paid for, which is impossible with no event log and a bare boolean
    // `manaCommitted`. What is lowered here is the LIVE board, mana already
    // spent and card already out of hand, with the objects in flight NAMED.
    //
    // LOADABLE INTO A LIVE GAME since issue #3515, unlike `hiddenHand`: what
    // stands behind an announcement — the payment, the target window, the cast
    // triggers — is already spent once the objects are in flight, so the
    // position plays forward as any response window does. The live loaders
    // refuse only a BUILT board nobody can act in
    // (`assertLiveGameCanContinue`).
    stack: v.optional(v.array(scenarioStackItemValidator)),
    // CR 603.3d / 601.2c — a triggered ability on the declared stack is still
    // ANNOUNCING its targets: its controller owes the choice, and nobody has
    // priority until it is made. The rebuild raises the announcement through
    // the engine's own sweep (`raiseTriggerTargetSelection`), which re-derives
    // the prompt from the item and the board; only an announcement with no
    // pick made yet is declared. Absent means no target choice is owed.
    triggerTargetAnnouncement: v.optional(v.boolean()),
    // CR 305.1 / 614.12a (issue #15033) — a land entry in progress whose own
    // choice is owed: played with an empty stack, or put by an effect with its
    // CR 614.12 payment still owed. Playing a land uses no stack, so the
    // choice has no stack object to checkpoint; the rebuild replays the entry
    // (`replayDeclaredLandEntry`) and the choice regenerates.
    landEntry: v.optional(scenarioLandEntryValidator),
    // CR 702.139c / ADR 0064 (issue #1392) — directly declare a companion
    // into a slot, bypassing the sideboard/maindeck auto-declare a
    // scenario's synthetic board never runs through. Mirrors
    // `debugSetupScenario`'s matching arg (`convex/game.ts`).
    companion: v.optional(
        v.object({
            name: v.string(),
            owner: v.optional(v.union(v.literal("me"), v.literal("opp"))),
            used: v.optional(v.boolean()),
        })
    ),
    // CR 400.11a — cards a seat owns OUTSIDE the game (its sideboard), the
    // pool a Wish brings a card in from. A scenario's synthetic board never
    // runs the sideboard snapshot at game init, so it names them here.
    // Mirrors `debugSetupScenario`'s matching arg (`convex/game.ts`).
    outsideGame: v.optional(
        v.array(
            v.object({
                name: v.string(),
                owner: v.optional(v.union(v.literal("me"), v.literal("opp"))),
            })
        )
    ),
});

export type ScenarioCard = {
    name: string;
    owner: "me" | "opp";
    /** CR 111 / 707.2 — place a TOKEN whose shape `name` names in the token
     *  catalogue (`convex/cards/tokenCatalogue.ts`), rather than a card.
     *  Battlefield only. */
    token?: boolean;
    zone?: "hand" | "battlefield" | "library" | "graveyard" | "exile";
    tapped?: boolean;
    count?: number;
    position?: number;
    attachedTo?: string;
    damageMarked?: number;
    faceDown?: boolean;
    /** CR 701.58a — with `faceDown`, battlefield: staged CLOAKED. See the
     *  validator's own note. */
    cloaked?: boolean;
    /** CR 708.6 — with `faceDown`, battlefield: the reference other entries
     *  point at this face-down permanent by. See the validator's own note. */
    handle?: string;
    /** CR 712.6d — battlefield, a nonmodal DFC placed back face up. See the
     *  validator's own note. */
    transformed?: boolean;
    /** CR 709.5c — battlefield, a Room: the doors it holds unlocked. See the
     *  validator's own note. */
    unlockedDoors?: ("left" | "right")[];
    faceDownExile?: boolean;
    castableFromExile?: boolean;
    castableFromExileIncludesLand?: boolean;
    plotted?: boolean;
    warpExiled?: boolean;
    /** CR 702.185a (issue #9875) — battlefield: cast for its warp cost, its
     *  end-step exile still owed. See the validator's own note. */
    warped?: boolean;
    /** CR 702.88a / 702.35a (issue #9875) — exile: awaiting its reflexive
     *  Rebound / Madness cast-trigger. See the validator's own note. */
    reboundExiled?: boolean;
    madnessExiled?: boolean;
    /** CR 716.3d — exile: an Adventured Card. See the validator's own note. */
    adventured?: boolean;
    counters?: Record<string, number>;
    /** CR 602.5 (issue #3448) — per-turn activation tallies already spent,
     *  keyed by ability id. Any zone; see the validator's own note. */
    activations?: Record<string, number>;
    /** CR 608.2 / 514.2 (issue #3453) — per-turn resolution tallies of the
     *  TRIGGERED abilities sourced by this card, keyed by triggered-ability
     *  id. See the validator's note for why it is per-card. */
    abilityResolutions?: Record<string, number>;
    /** CR 606.3 — loyalty abilities this permanent has already activated this
     *  turn (the per-permanent tally, not `activations`' per-ability one).
     *  See the validator's own note. */
    loyaltyActivations?: number;
    attackedLastTurn?: boolean;
    summoningSick?: boolean;
    /** CR 106.4 / 603.3 (issue #3451) — this source's mana is already spent,
     *  so the untap-to-refund toggle refuses it. Battlefield only; see the
     *  validator's own note. */
    manaCommitted?: boolean;
    /** CR 603.3 (issue #3451) — this source's most-recent tap-for-mana put a
     *  triggered ability on the stack, which has no undo. The sibling marker
     *  of `manaCommitted`; battlefield only. */
    tapTriggerCommitted?: boolean;
    /** CR 502.1 (issue #3451) — was this permanent untapped when its
     *  controller's untap step began? Read by "if ~ started the turn untapped"
     *  upkeep triggers. Battlefield only; not derivable from `tapped`. */
    startedTurnUntapped?: boolean;
    /** CR 702.33d / 603.4 — the cast facts the permanent kept from its spell
     *  (`CardInstanceState` fields of the same names). Battlefield only; see
     *  the validator's own note. */
    wasKicked?: boolean;
    kickerPayments?: Record<string, number>;
    unkickedCostPayments?: Record<string, number>;
    notedManaSpentOnCast?: Record<string, number>;
    /** CR 608.2h / 603.10a — the counters the card left the battlefield with
     *  (last known information). See the validator's own note. */
    countersAtLeave?: Record<string, number>;
    /** CR 400.7 — graveyard: put there this turn. See the validator's own
     *  note. */
    putIntoGraveyardThisTurn?: boolean | "battlefield";
    /** CR 608.2n / 701.6a — it reached a graveyard off the stack as a cast
     *  spell. See the validator's own note. */
    castSpellInGraveyard?: boolean;
    /** CR 302.6 / 400.7 — its controller changed this turn. See the
     *  validator's own note. */
    controlChangedThisTurn?: boolean;
    /** CR 702.74a — battlefield: its evoke cost was paid. See the validator's
     *  own note. */
    evoked?: boolean;
    /** CR 400.7d — how the card was cast and what its entry still owes. See
     *  `scenarioCastRouteValidator`. */
    castRoute?: ScenarioCastRoute;
    /** Issue #12465 — its damage and once-only history. See
     *  `scenarioCardHistoryValidator`. */
    history?: ScenarioCardHistory;
    /** Issue #12466 — its linked exile and zone-change riders. See
     *  `scenarioZoneChangeValidator`. */
    zoneChange?: ScenarioZoneChange;
    /** CR 614.12a / 608.2h — the choices kept on the card. See
     *  `scenarioCardChoicesValidator`. */
    cardChoices?: ScenarioCardChoices;
    /** CR 601.3 — the permissions to cast or play it from where it is. See
     *  `scenarioCastPermissionValidator`. */
    castPermission?: ScenarioCastPermission;
    /** CR 723.3a / 723.3b — battlefield: prepared or not, where that is not
     *  what the card enters as. See the validator's own note. */
    prepared?: boolean;
    /** Issue #12471 — the continuous-effect overlays left on the permanent.
     *  See `scenarioCardOverlaysValidator`. */
    overlays?: ScenarioCardOverlays;
    /** CR 508.1 / 509.1 — the rules about attacking and blocking left on the
     *  permanent. See `scenarioCardCombatRulesValidator`. */
    combatRules?: ScenarioCardCombatRules;
    /** CR 502.3 / 701.43a / 611.2b — the untap restrictions left on the
     *  permanent. See `scenarioCardTurnStructureValidator`. */
    turnStructure?: ScenarioCardTurnStructure;
    /** The mana a battery noted. See
     *  `scenarioNotedManaValidator`. */
    notedMana?: ScenarioNotedMana;
    /** CR 707.2 — the copied object this permanent presents. With `token`,
     *  the token is created AS that copy (CR 111.1) and `name` is not read. */
    copyOf?: string;
    /** CR 707.9b — the copy's "except" clause, applied with `copyOf`. See
     *  the validator's own note. */
    copyExcept?: CopyExcept;
    /** CR 208.2 / 611.1 (issue #3459) — the animate CALL this battlefield
     *  permanent is animated by, in the engine's OWN vocabulary: the field is
     *  typed `AnimateSpec` rather than a parallel shape, because a second
     *  vocabulary for one effect is how the two drift. Re-executed by
     *  `buildStateFromScenario` through the animate primitive itself, so the
     *  expiry is real; `duration` absent means INDEFINITE (CR 611.2a), not
     *  "until end of turn". Battlefield only. */
    animated?: AnimateSpecWithPT;
    /** CR 613.7 — the order its continuous effects apply in. See
     *  `scenarioCardTimestampsValidator`. */
    timestamps?: ScenarioCardTimestamps;
};

/** CR 106.6 (issue #3460) — one unit of restricted floating mana in a spec, the
 *  read-path type of {@link scenarioRestrictedManaValidator}. `restriction` is
 *  the engine's own union here: the load path validates the stored string
 *  against {@link SCENARIO_MANA_RESTRICTIONS} and drops anything else, so a
 *  spec that reaches the builder names only members the engine enforces. */
export type ScenarioRestrictedMana = {
    color: string;
    amount: number;
    restriction?: ManaRestriction;
    /** CR 106.6 (issue #9388) — `RestrictedMana.chosenCreatureType`. */
    chosenCreatureType?: string;
    cantBeCounteredRider?: boolean;
    hasteRider?: boolean;
    /** CR 702.189a (issue #3235) — the engine's own union, not a restated
     *  string, so a second lifetime added there reds `tsc` here. */
    persistsUntil?: ManaPersistence;
};

/** CR 113.1b — see `scenarioGrantedAbilityValidator`. */
export type ScenarioGrantedAbility = {
    player: "me" | "opp";
    card: string;
    abilityId: string;
    duration: ScenarioContinuousEffectDuration;
    grantedAtTurn?: number;
};

/** CR 733.1a — see `scenarioPassUntilActionValidator`. */
export type ScenarioPassUntilAction = {
    player: "me" | "opp";
    ignoredStack: number[];
};

/** CR 114.2 — see `scenarioEmblemValidator`. */
export type ScenarioEmblem = {
    owner: "me" | "opp";
    emblem: string;
    timestamp?: number;
    /** CR 701.54c — see `scenarioEmblemValidator`. */
    temptations?: number;
};

/** CR 726.3 / 610.3 — see `scenarioMonarchReturnWatchValidator`. */
export type ScenarioMonarchReturnWatch = {
    source: ScenarioZoneObjectRef;
    controller: "me" | "opp";
};

/** CR 614.1c — the read-path twin of
 *  {@link scenarioLandEntryAnswersValidator}. */
export type ScenarioLandEntryAnswers = {
    chosenSubtypes?: string[];
    chosenName?: string;
    chosenPlayer?: "me" | "opp";
    entersTapped?: true;
    acceptedEntryCounters?: Record<string, number>;
    declinedEntryKeywords?: string[];
};

/** CR 305.1 / 614.12a — the read-path twin of
 *  {@link scenarioLandEntryValidator}. */
export type ScenarioLandEntry = {
    land: ScenarioZoneObjectRef;
    player: "me" | "opp";
    awaiting: "as-enters" | "entry-payment";
    face?: "back";
    answers?: ScenarioLandEntryAnswers;
};

/** CR 601.3b — the read-path twin of
 *  {@link scenarioCastTimingFlashGrantValidator}. `cardTypes` is the engine's
 *  own `CardType`, so the builder writes it onto the live grant uncast. */
export type ScenarioCastTimingFlashGrant = {
    player: "me" | "opp";
    cardTypes?: CardType[];
};

/** CR 601.3 — the read-path twin of {@link scenarioCastLockValidator}. */
export type ScenarioCastLock = {
    player: "me" | "opp";
    cardTypes?: CardType[];
    excludeCardTypes?: CardType[];
};

/** CR 611.2a — the read-path twin of
 *  {@link scenarioPlayerRestrictionValidator}, its kind and duration the
 *  engine's own unions. */
export type ScenarioPlayerRestriction = {
    player: "me" | "opp";
    kind: PlayerRestrictionKind;
    duration?: PlayerRestrictionDuration;
    untilNextTurnOf?: "me" | "opp";
};

/** CR 702 — the read-path twin of {@link scenarioKeywordParameterValidator}.
 *  Taken from the ENGINE's own union rather than restated, so a parameter kind
 *  added there reds `tsc` here instead of silently round-tripping as an
 *  unparameterised keyword. */
export type ScenarioKeywordParameter = ContinuousEffectKeywordParameter;

/** CR 613 — the read-path twin of
 *  {@link scenarioContinuousEffectPayloadValidator}: the members of the
 *  engine's payload union a presented card NAME can carry whole. `Extract`ed
 *  from that union rather than restated, so a shape change in the engine (a
 *  third optional on `pt-set`, say) reds `tsc` in the lowering instead of
 *  quietly dropping a field on the way through. */
export type ScenarioContinuousEffectPayload = Extract<
    ContinuousEffectInlinePayload,
    {
        kind:
            | "pt-modify"
            | "pt-set"
            | "pt-switch"
            | "keyword-grant"
            | "keyword-remove"
            | "ability-loss"
            | "supertype-change"
            | "color-change";
    }
>;

/** CR 611.2a — the spec mirror of the engine's stored `Duration`, with
 *  `playerId` replaced by a SEAT. */
export type ScenarioContinuousEffectDuration = {
    phase: Duration["phase"];
    skip?: number;
    player?: "me" | "opp";
};

/** CR 611.2a / 613 (issue #3488) — one lowered registry entry. The
 *  layer/sublayer pairing is the ENGINE's own `ContinuousEffectSlot`, so `tsc`
 *  rejects a layer-7 entry with no sublayer (CR 613.4 orders within sublayers)
 *  and any other layer carrying one. */
export type ScenarioContinuousEffect = ContinuousEffectSlot & {
    /** Affected permanents by PRESENTED card name, per seat — the
     *  `attachedTo` convention, where a repeated name names a second
     *  instance. */
    affected: { me?: string[]; opp?: string[] };
    /** CR 611.2c — the controller the effect was created with. */
    controller: "me" | "opp";
    /** CR 611.2a — absent means INDEFINITE. */
    duration?: ScenarioContinuousEffectDuration;
    payload: ScenarioContinuousEffectPayload;
    characteristicDefining?: boolean;
    /** CR 613.7b — its rank in the board's timestamp order. */
    timestamp?: number;
};

/** One permanent a combat list names — see
 *  {@link scenarioCombatantRefValidator}. */
export type ScenarioCombatantRef = string | { name: string; nth: number };

/** CR 508.1b — one attacker attacking a permanent, see `combat.attackTargets`. */
export type ScenarioAttackTarget = {
    attacker: number;
    target: string;
    nth?: number;
};

/** CR 508.1g / 702.154a — one chosen enlist cost, see `combat.enlists`. */
export type ScenarioEnlist = {
    attacker: number;
    enlisted: ScenarioCombatantRef;
};

/** CR 510.1 — a combatant by its place, see `scenarioCombatSideValidator`. */
export type ScenarioCombatSide = { attacker: number } | { blocker: number };

/** CR 510.1a-c — a damage recipient, see `scenarioDamageRecipientValidator`. */
export type ScenarioDamageRecipient =
    | ScenarioCombatSide
    | { player: "me" | "opp" }
    | { permanent: string; nth?: number };

/** CR 510.1 / 702.22j — one source of an open damage assignment. `split`
 *  absent: the source has no entry in the assignment map. */
export type ScenarioDamageAssignment = {
    source: ScenarioCombatSide;
    assigner?: "me" | "opp";
    split?: { to: ScenarioDamageRecipient; amount: number }[];
};

/** CR 510.1 — an open combat damage assignment, see `combat.damage`. */
export type ScenarioOpenDamage = {
    assignments: ScenarioDamageAssignment[];
    confirmedBy?: ("me" | "opp")[];
};

/** CR 508.1g / 508.1h — what the player has done towards a parked attack
 *  cost, see `combat.attackTax`. */
export type ScenarioAttackTax = {
    mana?: { tapped: ScenarioCombatantRef[] };
    sacrifice?: { picked: ScenarioCombatantRef[] };
};

/** The presented name (or handle) a {@link ScenarioCombatantRef} names. */
export function combatantRefName(ref: ScenarioCombatantRef): string {
    return typeof ref === "string" ? ref : ref.name;
}

/** CR 506.4 (issue #10120) — one attacker slot whose creature left the
 *  battlefield. See `scenarioSpecValidator`'s `combat.departed`. */
export type ScenarioDepartedAttacker = {
    slot: number;
    now?: ScenarioZoneObjectRef;
};

/** CR 506.4 (issue #10120) — one blocker whose creature left the battlefield,
 *  and the attacker slots it was declared against (CR 509.1a). */
export type ScenarioDepartedBlocker = {
    blocking: number[];
    now?: ScenarioZoneObjectRef;
};

/** CR 601.2c (issue #3513) — one announced target of a declared stack object.
 *  See `scenarioStackTargetValidator` for why `nth` exists and why
 *  `"hand-card"` is not a member. */
export type ScenarioStackTarget =
    | { kind: "permanent"; name: string; seat: "me" | "opp"; nth?: number }
    | { kind: "player"; seat: "me" | "opp" }
    | { kind: "stack"; index: number }
    | {
          kind: "graveyard-card";
          name: string;
          seat: "me" | "opp";
          nth?: number;
      };

/** CR 400.1 (issue #3516) — one object an event names, in any zone the spec
 *  places cards in. See `scenarioObjectRefValidator`. */
export type ScenarioObjectRef =
    | ScenarioZoneObjectRef
    | { zone: "stack"; index: number };

/** CR 400.1 — the half of {@link ScenarioObjectRef} that names a CARD by the
 *  zone it sits in. See `scenarioZoneObjectRefValidator`. */
export type ScenarioZoneObjectRef = {
    zone: "battlefield" | "graveyard" | "exile" | "hand";
    name: string;
    seat: "me" | "opp";
    nth?: number;
};

/** CR 603.2 (issue #3516) — one field of a firing event. See
 *  `scenarioEventValueValidator`. */
export type ScenarioEventValue =
    | { kind: "scalar"; value: unknown }
    | { kind: "player"; seat: "me" | "opp" }
    | { kind: "object"; ref: ScenarioObjectRef }
    | { kind: "objects"; refs: ScenarioObjectRef[] }
    | { kind: "target"; target: ScenarioStackTarget };

/** CR 603.2 (issue #3516) — the event a declared trigger fired on. See
 *  `scenarioTriggerEventValidator`. */
export type ScenarioTriggerEvent = {
    type: string;
    fields?: Record<string, ScenarioEventValue>;
};

/** CR 608.2 (issue #5525) — where the TOP object's resolution stopped
 *  and the answers it had already collected. See
 *  `scenarioResolutionCheckpointValidator`. */
export type ScenarioResolutionCheckpoint = {
    step: number;
    collected?: Record<string, ScenarioEventValue[]>;
};

/** The keywords whose engine-owned trigger a `keywordTrigger` stack entry can
 *  declare (issue #9875). */
export type ScenarioKeywordTrigger = "rebound" | "madness" | "warp";

/**
 * Where each keyword's trigger expects its SUBJECT (issue #9875) — the zone
 * its resolution looks the card up in, so the only zone a declaration may name
 * it in: Rebound and Madness act on the card still in EXILE (CR 702.88a,
 * CR 702.35a), Warp on the permanent the spell became (CR 702.185a).
 * Exhaustive over `ScenarioKeywordTrigger`, so a new keyword cannot be added
 * without deciding this.
 */
export const KEYWORD_TRIGGER_SUBJECT_ZONE: Record<
    ScenarioKeywordTrigger,
    "exile" | "battlefield"
> = {
    rebound: "exile",
    madness: "exile",
    warp: "battlefield",
};

/** A `trigger` entry's source when it is not a battlefield permanent: its
 *  spell on the stack (CR 702.85a), or the departed card in a graveyard or in
 *  exile (CR 603.10a) — the one form an `ability` entry may carry too. See
 *  `scenarioStackItemValidator.source`. */
export type ScenarioTriggerSource =
    | { zone: "stack"; index: number }
    | ScenarioDepartedSource;

/** CR 603.10a / 608.2h — a departed source, the card in a graveyard or in
 *  exile. */
export type ScenarioDepartedSource = {
    zone: "graveyard" | "exile";
    seat: "me" | "opp";
    nth?: number;
};

/** CR 608.2h — a departed source's last known information. See
 *  `scenarioSourceLkiValidator`. */
export type ScenarioSourceLki = {
    power?: number;
    tapped?: boolean;
    damageMarked?: number;
    summoningSick?: boolean;
};

/** CR 405.1 (issue #3513, #3516) — one object on the declared stack. See
 *  `scenarioStackItemValidator` for the shape's rationale. */
export type ScenarioStackItem = {
    kind: "spell" | "ability" | "trigger" | "keywordTrigger";
    name: string;
    controller: "me" | "opp";
    keyword?: ScenarioKeywordTrigger;
    subject?: ScenarioObjectRef;
    sourceSeat?: "me" | "opp";
    source?: ScenarioTriggerSource;
    sourceLki?: ScenarioSourceLki;
    abilityId?: string;
    event?: ScenarioTriggerEvent;
    targets?: ScenarioStackTarget[];
    x?: number;
    castOffSorceryTiming?: boolean;
    castFromZone?: "exile" | "graveyard" | "library" | "outsideGame";
    castExiled?: ScenarioExiledCardRef[];
    additionalSacrificeSnapshot?: ScenarioCostSnapshot;
    costTapped?: ScenarioCostTapped;
    grantedFlashback?: CardInstanceState["grantedFlashback"];
    kickerPayments?: Record<string, number>;
    unkickedCostPayments?: Record<string, number>;
    notedManaSpent?: Record<string, number>;
    chosenModeIds?: string[];
    modeTargetCounts?: number[];
    sourceNth?: number;
    resolution?: ScenarioResolutionCheckpoint;
    hasteWhileControlledBy?: "me" | "opp";
    originalCaster?: "me" | "opp";
    actingPlayer?: "me" | "opp";
    restrictedXManaOwed?: number;
    splicedCardIds?: string[];
    targetAmounts?: number[];
} & { [K in ScenarioCastModeFlag]?: boolean } & {
    [K in ScenarioSpellDepartureFlag]?: boolean;
} & { [K in ScenarioSpellRiderFlag]?: boolean };

/** CR 607.2q — one card exiled to pay a spell's cost. See
 *  `scenarioExiledCardRefValidator`. */
export type ScenarioExiledCardRef = {
    name: string;
    seat: "me" | "opp";
    nth?: number;
};

/** CR 118.8 / 608.2h — a cost victim's last-known characteristics. See
 *  `scenarioCostSnapshotValidator`. */
export type ScenarioCostSnapshot = {
    card?: ScenarioZoneObjectRef;
    mv: number;
    subtypes?: string[];
    power?: number;
    toughness?: number;
    colors?: Color[];
    types?: string[];
    supertypes?: string[];
};

/** CR 602.2b / 608.2h — the permanent tapped to pay an activation cost. See
 *  `scenarioCostTappedValidator`. */
export type ScenarioCostTapped = {
    card?: ScenarioZoneObjectRef;
    lkiPower?: number;
    lkiToughness?: number;
};

/** The value shape of each cast-route field (`scenarioCastRouteValidator`). */
type CastRouteFieldShape = "flag" | "number" | "counts" | "strings" | "riders";

/**
 * CR 400.7d — every field `ScenarioCard.castRoute` carries, by the shape of its
 * value: the one list the lowering, the rebuild and the normalizer iterate.
 */
export const SCENARIO_CAST_ROUTE_FIELDS = {
    castOffSorceryTiming: "flag",
    chosenXOnCast: "number",
    overloaded: "flag",
    dashed: "flag",
    impended: "flag",
    escaped: "flag",
    echoPending: "flag",
    madnessTriggerPending: "flag",
    castDeclinedExileRoute: "flag",
    castUnderGraveyardPermission: "flag",
    acceptedEntryCounters: "counts",
    declinedEntryKeywords: "strings",
    entryGrantRiders: "riders",
    entryCounterRiders: "strings",
} as const satisfies Partial<
    Record<keyof CardInstanceState, CastRouteFieldShape>
>;

/** A key of {@link SCENARIO_CAST_ROUTE_FIELDS}. */
export type ScenarioCastRouteKey = keyof typeof SCENARIO_CAST_ROUTE_FIELDS;

/** Every {@link ScenarioCastRouteKey}, in the table's order. */
export const SCENARIO_CAST_ROUTE_KEYS = Object.keys(
    SCENARIO_CAST_ROUTE_FIELDS
) as ScenarioCastRouteKey[];

/** CR 400.7d — the cast-route facts of one card, in the engine's own field
 *  names and shapes. See `scenarioCastRouteValidator`. */
export type ScenarioCastRoute = Pick<CardInstanceState, ScenarioCastRouteKey>;

/** What `scenarioCastRouteValidator` accepts on the write path. */
type ScenarioCastRouteValidated = Infer<typeof scenarioCastRouteValidator>;

/**
 * Compile-time lock between `scenarioCastRouteValidator` and
 * {@link SCENARIO_CAST_ROUTE_FIELDS}: the same keys, the same value shapes, in
 * both directions. A row added to the table and not the validator would pass
 * every round trip, then throw at the `debugSetupScenario` / save boundary;
 * this reds `tsc` instead.
 */
export type ScenarioCastRouteValidatorLock = [
    AssertTrue<
        ScenarioCastRouteValidated extends ScenarioCastRoute ? true : false
    >,
    AssertTrue<
        ScenarioCastRoute extends ScenarioCastRouteValidated ? true : false
    >,
    AssertTrue<
        [
            Exclude<keyof ScenarioCastRouteValidated, ScenarioCastRouteKey>,
        ] extends [never]
            ? true
            : false
    >,
    AssertTrue<
        [
            Exclude<ScenarioCastRouteKey, keyof ScenarioCastRouteValidated>,
        ] extends [never]
            ? true
            : false
    >,
];
type AssertTrue<T extends true> = T;

/** Whether a cast-route value says anything: `true`, a number (X = 0 is a
 *  value), a non-empty record or list. What it does not say is left out of
 *  the spec, as the engine leaves the field out of the card. */
export function castRouteValueCarried(value: unknown): boolean {
    if (value === undefined || value === null || value === false) return false;
    if (Array.isArray(value)) return value.length > 0;
    if (typeof value === "object") return Object.keys(value).length > 0;
    return true;
}

/** A copy of one cast-route value, so neither side of a round trip writes
 *  into the other. */
export function copyCastRouteValue<K extends ScenarioCastRouteKey>(
    value: NonNullable<ScenarioCastRoute[K]>
): NonNullable<ScenarioCastRoute[K]> {
    return structuredClone(value);
}

/** Issue #12465 — the `CardInstanceState` fields `ScenarioCard.history`
 *  carries verbatim, in the engine's own shapes. */
export const SCENARIO_CARD_HISTORY_VALUE_KEYS = [
    "dealtDamageToOpponentThisTurn",
    "dealtDeathtouchDamage",
    "exhaustedAbilities",
    "triggersThisTurn",
    "actionsTakenThisTurn",
    "manaAddedByAbilitiesThisTurn",
] as const satisfies readonly (keyof CardInstanceState)[];

/** Issue #12465 — the `CardInstanceState` fields `ScenarioCard.history`
 *  carries as spec references: lists of OTHER objects' instance ids. */
export const SCENARIO_CARD_HISTORY_REF_KEYS = [
    "damagedBySources",
    "damagedPermanentsThisGame",
] as const satisfies readonly (keyof CardInstanceState)[];

/** A key of {@link SCENARIO_CARD_HISTORY_REF_KEYS}. */
export type ScenarioCardHistoryRefKey =
    (typeof SCENARIO_CARD_HISTORY_REF_KEYS)[number];

/** Issue #12465 — one card's history. See `scenarioCardHistoryValidator`. */
export type ScenarioCardHistory = Pick<
    CardInstanceState,
    (typeof SCENARIO_CARD_HISTORY_VALUE_KEYS)[number]
> & {
    [K in ScenarioCardHistoryRefKey]?: ScenarioZoneObjectRef[];
};

/** What `scenarioCardHistoryValidator` accepts on the write path. */
type ScenarioCardHistoryValidated = Infer<typeof scenarioCardHistoryValidator>;

/** Compile-time lock between `scenarioCardHistoryValidator` and
 *  {@link ScenarioCardHistory}, both directions (the cast-route lock's
 *  reason). */
export type ScenarioCardHistoryValidatorLock = [
    AssertTrue<
        ScenarioCardHistoryValidated extends ScenarioCardHistory ? true : false
    >,
    AssertTrue<
        ScenarioCardHistory extends ScenarioCardHistoryValidated ? true : false
    >,
    AssertTrue<
        [
            Exclude<
                keyof ScenarioCardHistoryValidated,
                keyof ScenarioCardHistory
            >,
        ] extends [never]
            ? true
            : false
    >,
    AssertTrue<
        [
            Exclude<
                keyof ScenarioCardHistory,
                keyof ScenarioCardHistoryValidated
            >,
        ] extends [never]
            ? true
            : false
    >,
];

/** Issue #12466 — the `CardInstanceState` fields `ScenarioCard.zoneChange`
 *  carries verbatim, in the engine's own shapes. */
export const SCENARIO_ZONE_CHANGE_VALUE_KEYS = [
    "keywordsAtLeave",
    "exileOnDeath",
    "exileOnLeave",
] as const satisfies readonly (keyof CardInstanceState)[];

/** Issue #12466 — one card's linked exile and zone-change riders. See
 *  `scenarioZoneChangeValidator`. */
export type ScenarioZoneChange = Pick<
    CardInstanceState,
    (typeof SCENARIO_ZONE_CHANGE_VALUE_KEYS)[number]
> & {
    exiledBy?: ScenarioZoneObjectRef;
    createdBy?: ScenarioZoneObjectRef;
    linkedToken?: ScenarioZoneObjectRef;
};

/** CR 610.3 / 603.7a (issue #12466) — one exile-and-return record. See
 *  `scenarioExileHeldValidator`. */
export type ScenarioExileHeld = {
    source: ScenarioZoneObjectRef;
    host: ScenarioZoneObjectRef;
    attached?: ScenarioZoneObjectRef[];
    meldPartners?: ScenarioZoneObjectRef[];
    counters?: Record<string, number>;
    returnTapped?: boolean;
};

/** What the two validators accept on the write path. */
type ScenarioZoneChangeValidated = Infer<typeof scenarioZoneChangeValidator>;
type ScenarioExileHeldValidated = Infer<typeof scenarioExileHeldValidator>;

/** Compile-time lock between the two validators and their types, both
 *  directions (the cast-route lock's reason). */
export type ScenarioZoneChangeValidatorLock = [
    AssertTrue<
        ScenarioZoneChangeValidated extends ScenarioZoneChange ? true : false
    >,
    AssertTrue<
        ScenarioZoneChange extends ScenarioZoneChangeValidated ? true : false
    >,
    AssertTrue<
        [
            | Exclude<
                  keyof ScenarioZoneChangeValidated,
                  keyof ScenarioZoneChange
              >
            | Exclude<
                  keyof ScenarioZoneChange,
                  keyof ScenarioZoneChangeValidated
              >,
        ] extends [never]
            ? true
            : false
    >,
    AssertTrue<
        ScenarioExileHeldValidated extends ScenarioExileHeld ? true : false
    >,
    AssertTrue<
        ScenarioExileHeld extends ScenarioExileHeldValidated ? true : false
    >,
    AssertTrue<
        [
            | Exclude<keyof ScenarioExileHeldValidated, keyof ScenarioExileHeld>
            | Exclude<
                  keyof ScenarioExileHeld,
                  keyof ScenarioExileHeldValidated
              >,
        ] extends [never]
            ? true
            : false
    >,
];

/** CR 603.7a — every timing a delayed trigger can wait for, `satisfies` the
 *  engine's union both ways, so a new timing reds `tsc` here rather than being
 *  dropped from a stored spec. */
const DELAYED_TIMING_SET: Record<DelayedTriggerTiming, true> = {
    "next-end-step": true,
    "player-next-turn-end-step": true,
    "next-end-of-combat": true,
    "next-draw-step": true,
    "next-main-phase": true,
    "next-upkeep": true,
    "each-own-upkeep": true,
    "each-own-precombat-main": true,
    "next-cleanup-step": true,
    "leaves-battlefield": true,
    dies: true,
    "leaves-battlefield-indefinite": true,
    "control-lost": true,
    "this-turn-creature-blocks": true,
    "becomes-blocked-by": true,
    "this-turn-creature-deals-combat-damage-to-player": true,
    "attacks-unblocked": true,
    "until-next-turn-creature-attacks-you": true,
    "until-next-turn-creatures-attack-your-opponents": true,
    "this-turn-watched-creature-deals-combat-damage": true,
    "this-turn-watched-creature-attacks-monarch": true,
    "this-turn-you-attack": true,
    "this-turn-whenever": true,
    "this-turn-next-instant-sorcery-cast": true,
    "until-end-of-your-next-turn-spell-cast": true,
    "this-turn-damage-prevented-this-way": true,
};

/** Whether a stored timing is one the engine fires. */
export function isDelayedTriggerTiming(
    value: string
): value is DelayedTriggerTiming {
    return Object.prototype.hasOwnProperty.call(DELAYED_TIMING_SET, value);
}

/** CR 603.7c — one value a delayed trigger's body reads. See
 *  `scenarioDelayedPayloadValueValidator`. */
export type ScenarioDelayedPayloadValue =
    | { kind: "player"; seat: "me" | "opp" }
    | { kind: "object"; ref: ScenarioZoneObjectRef }
    | { kind: "objects"; refs: ScenarioZoneObjectRef[] };

/** CR 603.7a (issue #12470) — one pending delayed trigger. See
 *  `scenarioDelayedTriggerValidator`. `timing` is read as a string because a
 *  stored row is: {@link isDelayedTriggerTiming} narrows it. */
export type ScenarioDelayedTrigger = {
    id?: string;
    card: string;
    triggerId: string;
    controller: "me" | "opp";
    timing: string;
    payload?: Record<string, ScenarioDelayedPayloadValue>;
    effects?: EffectOp[];
    oracleText?: string;
    targetPlayer?: "me" | "opp";
    scheduledOnTurn?: number;
    expiresAfterOwnTurn?: number;
    targetRequirement?: TargetRequirement;
    watch?: ScenarioZoneObjectRef;
    source?: ScenarioZoneObjectRef;
    blockerColors?: Color[];
    preventedSourceColors?: Color[];
    head?: TriggerHead;
    reboundCard?: ScenarioZoneObjectRef;
    warpCard?: ScenarioZoneObjectRef;
};

/** CR 603.7 / 514.2 (issue #12470) — one turn-scoped lifegain watch. See
 *  `scenarioDamageTriggeredLifegainValidator`. */
export type ScenarioDamageTriggeredLifegain = {
    watch: ScenarioZoneObjectRef;
    controller: "me" | "opp";
    duration: ScenarioContinuousEffectDuration;
};

type ScenarioDelayedTriggerValidated = Infer<
    typeof scenarioDelayedTriggerValidator
>;
type ScenarioDamageTriggeredLifegainValidated = Infer<
    typeof scenarioDamageTriggeredLifegainValidator
>;

/** Compile-time lock between the two validators and their types, both
 *  directions (the cast-route lock's reason). */
export type ScenarioDelayedTriggerValidatorLock = [
    AssertTrue<
        ScenarioDelayedTriggerValidated extends ScenarioDelayedTrigger
            ? true
            : false
    >,
    AssertTrue<
        ScenarioDelayedTrigger extends ScenarioDelayedTriggerValidated
            ? true
            : false
    >,
    AssertTrue<
        [
            | Exclude<
                  keyof ScenarioDelayedTriggerValidated,
                  keyof ScenarioDelayedTrigger
              >
            | Exclude<
                  keyof ScenarioDelayedTrigger,
                  keyof ScenarioDelayedTriggerValidated
              >,
        ] extends [never]
            ? true
            : false
    >,
    AssertTrue<
        ScenarioDamageTriggeredLifegainValidated extends ScenarioDamageTriggeredLifegain
            ? true
            : false
    >,
    AssertTrue<
        ScenarioDamageTriggeredLifegain extends ScenarioDamageTriggeredLifegainValidated
            ? true
            : false
    >,
];

/** The `CardInstanceState` fields `ScenarioCard.cardChoices` carries
 *  verbatim, in the engine's own shapes. */
export const SCENARIO_CARD_CHOICE_VALUE_KEYS = [
    "chosenName",
    "chosenSubtypes",
    "chosenModeId",
    "pileLabel",
] as const satisfies readonly (keyof CardInstanceState)[];

/** One slot of a captured row. See `scenarioCapturedBindingValidator`. */
export type ScenarioCapturedValue =
    | { kind: "scalar"; value: string }
    | { kind: "player"; seat: "me" | "opp" }
    | { kind: "object"; ref: ScenarioZoneObjectRef };

/** CR 608.2h — one captured binding row. See
 *  `scenarioCapturedBindingValidator`. */
export type ScenarioCapturedBinding = {
    name: string;
    values: ScenarioCapturedValue[];
};

/** The choices kept on one card. See `scenarioCardChoicesValidator`. */
export type ScenarioCardChoices = Pick<
    CardInstanceState,
    (typeof SCENARIO_CARD_CHOICE_VALUE_KEYS)[number]
> & {
    chosenPlayer?: "me" | "opp";
    capturedBindings?: ScenarioCapturedBinding[];
};

/** What the validator accepts on the write path. */
type ScenarioCardChoicesValidated = Infer<typeof scenarioCardChoicesValidator>;

/** Compile-time lock between the validator and its type, both directions
 *  (the cast-route lock's reason). */
export type ScenarioCardChoicesValidatorLock = [
    AssertTrue<
        ScenarioCardChoicesValidated extends ScenarioCardChoices ? true : false
    >,
    AssertTrue<
        ScenarioCardChoices extends ScenarioCardChoicesValidated ? true : false
    >,
    AssertTrue<
        [
            | Exclude<
                  keyof ScenarioCardChoicesValidated,
                  keyof ScenarioCardChoices
              >
            | Exclude<
                  keyof ScenarioCardChoices,
                  keyof ScenarioCardChoicesValidated
              >,
        ] extends [never]
            ? true
            : false
    >,
];

/** The seat-named keys of `ScenarioCard.castPermission`. */
export const SCENARIO_CAST_PERMISSION_SEAT_KEYS = [
    "castableFromExileBy",
    "castableFromGraveyardBy",
] as const satisfies readonly (keyof CardInstanceState)[];

/** Its verbatim keys, by the shape the tolerant load reads each as. */
export const SCENARIO_CAST_PERMISSION_VALUE_KEYS = {
    castableFromExileUntilTurn: "number",
    castableFromExileUntilOwnTurn: "number",
    castableFromExileUntilOwnUpkeep: "number",
    castableFromExileFromTurn: "number",
    castableFromExileFromOwnTurn: "number",
    castableFromExileIncludesLand: "flag",
    castFromExileNotAsAdventure: "flag",
    castFromExileWithoutPayingManaCost: "flag",
    castFromExileManaSubstitution: "breadth",
    castFromExileCostIncrease: "record",
    castFromExileAlternativeCost: "record",
    castableFromExileCondition: "record",
    plottedOnTurn: "number",
    foretold: "flag",
    foretoldOnTurn: "number",
    grantedForetellCost: "record",
    warpExiledOnTurn: "number",
    castableFromGraveyardUntilTurn: "number",
    castableFromGraveyardIncludesLand: "flag",
    castFromGraveyardWithoutPayingManaCost: "flag",
    castFromGraveyardExilesOnResolve: "flag",
    grantedFlashback: "record",
    discardedOnTurn: "number",
} as const satisfies Partial<
    Record<keyof CardInstanceState, "number" | "flag" | "breadth" | "record">
>;

/** A verbatim key of `ScenarioCard.castPermission`. */
export type ScenarioCastPermissionValueKey =
    keyof typeof SCENARIO_CAST_PERMISSION_VALUE_KEYS;

/** The permissions kept on one card. See `scenarioCastPermissionValidator`. */
export type ScenarioCastPermission = Pick<
    CardInstanceState,
    ScenarioCastPermissionValueKey
> &
    Partial<
        Record<
            (typeof SCENARIO_CAST_PERMISSION_SEAT_KEYS)[number],
            "me" | "opp"
        >
    >;

/** Every field of the ONE grant a card in exile holds, its grantee first: what
 *  `revokeExilePlayGrant` (`phases.ts`) ends together. */
export const EXILE_GRANT_KEYS = [
    "castableFromExileBy",
    "castableFromExileUntilTurn",
    "castableFromExileUntilOwnTurn",
    "castableFromExileUntilOwnUpkeep",
    "castableFromExileFromTurn",
    "castableFromExileFromOwnTurn",
    "castableFromExileIncludesLand",
    "castFromExileNotAsAdventure",
    "castFromExileWithoutPayingManaCost",
    "castFromExileManaSubstitution",
    "castFromExileCostIncrease",
    "castFromExileAlternativeCost",
    "castableFromExileCondition",
] as const satisfies readonly (keyof ScenarioCastPermission)[];

/** Every field of the grant a card in a graveyard holds, its grantee first. */
export const GRAVEYARD_GRANT_KEYS = [
    "castableFromGraveyardBy",
    "castableFromGraveyardUntilTurn",
    "castableFromGraveyardIncludesLand",
    "castFromGraveyardWithoutPayingManaCost",
    "castFromGraveyardExilesOnResolve",
] as const satisfies readonly (keyof ScenarioCastPermission)[];

/** The block's keys, one permission per row. */
const SCENARIO_CAST_PERMISSION_GROUPS: readonly (readonly (keyof ScenarioCastPermission)[])[] =
    [
        EXILE_GRANT_KEYS,
        GRAVEYARD_GRANT_KEYS,
        ["foretold", "foretoldOnTurn", "grantedForetellCost"],
        ["plottedOnTurn"],
        ["warpExiledOnTurn"],
        ["grantedFlashback"],
        ["discardedOnTurn"],
    ];

/** What the validator accepts on the write path. */
type ScenarioCastPermissionValidated = Infer<
    typeof scenarioCastPermissionValidator
>;

/** Compile-time lock between the validator and its type, both directions
 *  (the cast-route lock's reason). */
export type ScenarioCastPermissionValidatorLock = [
    AssertTrue<
        ScenarioCastPermissionValidated extends ScenarioCastPermission
            ? true
            : false
    >,
    AssertTrue<
        ScenarioCastPermission extends ScenarioCastPermissionValidated
            ? true
            : false
    >,
    AssertTrue<
        [
            | Exclude<
                  keyof ScenarioCastPermissionValidated,
                  keyof ScenarioCastPermission
              >
            | Exclude<
                  keyof ScenarioCastPermission,
                  keyof ScenarioCastPermissionValidated
              >,
        ] extends [never]
            ? true
            : false
    >,
];

/** CR 601.3 — one player-wide graveyard permission. See
 *  `scenarioGraveyardPlayPermissionValidator`. */
export type ScenarioGraveyardPlayPermission = Pick<
    GraveyardPlayPermission,
    | "actions"
    | "cardTypes"
    | "maxManaValue"
    | "oncePerTurn"
    | "yourTurnOnly"
    | "additionalCost"
    | "entersWithCounter"
> & { player: "me" | "opp"; source?: ScenarioZoneObjectRef };

/** One graveyard permission used this turn. See
 *  `scenarioGraveyardPermissionUseValidator`. */
export type ScenarioGraveyardPermissionUse = {
    player: "me" | "opp";
    source?: ScenarioZoneObjectRef;
    permission?: number;
};

/** Issue #12471 — the overlays left on one permanent. See
 *  `scenarioCardOverlaysValidator`. */
export type ScenarioCardOverlays = {
    subtypeAdds?: string[];
    monstrous?: true;
    ringBearer?: true;
    saddled?: true;
    solved?: true;
    classLevel?: number;
    regenerationShields?: number;
    cantBeRegeneratedThisTurn?: true;
    damageLockThisTurn?: true;
    supertypeChanges?: ScenarioSupertypeChange[];
    typeLineSets?: CardType[][];
    textChanges?: ScenarioTextChange[];
    colorSets?: ScenarioColorSet[];
    subtypeSets?: ScenarioSubtypeSet[];
    control?: ScenarioControlLedger;
    sourceTappedPT?: ScenarioSourceTappedPT[];
    enchantRestriction?: ScenarioEnchantRestriction;
    abilityLosses?: ScenarioAbilityLoss[];
    abilityGrants?: ScenarioAbilityGrant[];
};

/** CR 613.1f — one "loses all abilities"; `source` is what it lasts as long
 *  as, absent when it does not end. */
export type ScenarioAbilityLoss = { source?: ScenarioZoneObjectRef };

/** CR 611.2a — one ability a resolved effect granted with no duration: the
 *  template `abilityId` on the card named `card`, in that card's grant
 *  templates (`triggeredGrantTemplates` for a triggered one), or in its own
 *  `activatedAbilities` when `origin` is `"card-abilities"`. */
export type ScenarioAbilityGrant = {
    kind: "activated" | "triggered";
    card: string;
    abilityId: string;
    origin?: "card-abilities";
};

/** CR 613.1b / 108.3 — the layer-2 control ledger a resolving ability left,
 *  rows in timestamp order, without their timestamps. */
export type ScenarioControlLedger = {
    /** CR 108.3 — the card's owner. */
    owner: "me" | "opp";
    /** The controller layer 2 starts from, before any row applies. */
    base: "me" | "opp";
    changes: ScenarioControlChange[];
};

/** One row of {@link ScenarioControlLedger}. */
export type ScenarioControlChange = {
    /** The controller this change installs. */
    controller: "me" | "opp";
    /** The controller it was applied over (the engine's
     *  `previousControllerId`), kept verbatim: a row spliced out below it
     *  does not re-patch it. */
    previous: "me" | "opp";
    /** The object that imposed it (the engine's `auraId`). */
    source: ScenarioZoneObjectRef;
    /** CR 611.2b — the "for as long as" condition, the controller it names
     *  by seat. */
    condition?:
        | { kind: "controller-controls-source"; controller: "me" | "opp" }
        | { kind: "source-tapped-and-power-ge" }
        | { kind: "source-tapped" };
    /** CR 611.2a — "until end of turn". */
    duration?: ScenarioContinuousEffectDuration;
    /** CR 701.26a — tap it when this change ends. */
    tapOnLoss?: true;
};

/** CR 611.2b — one P/T modification held while its source stays tapped. */
export type ScenarioSourceTappedPT = {
    power: number;
    toughness: number;
    source: ScenarioZoneObjectRef;
};

/** CR 303.4 — an enchant clause granted to the permanent, its instance form
 *  (`hostId`) a zone reference. */
export type ScenarioEnchantRestriction = {
    types?: CardType[];
    players?: true;
    host?: ScenarioZoneObjectRef;
    typeOrSubtype?: {
        types: CardType[];
        subtypes: string[];
        supertypes?: CardSupertype[];
    };
};

/** Issue #12830 — one row of the CR 105.3 / 613.1e colour ledger, without its
 *  timestamp. `duration` absent = indefinite (CR 611.2a). */
/** CR 612.1 — one text change, without its timestamp: timed when it carries a
 *  `duration` ("until end of turn"), indefinite otherwise (CR 611.2a). */
export type ScenarioTextChange = TextChange & {
    duration?: ScenarioContinuousEffectDuration;
};

export type ScenarioColorSet = {
    colors: Color[];
    duration?: ScenarioContinuousEffectDuration;
};

/** Issue #12830 — one CR 205.1a subtype SET, without its timestamp: timed
 *  when it carries a `duration`, indefinite otherwise. */
export type ScenarioSubtypeSet = {
    subtypes: string[];
    restoreSubtypes: string[];
    duration?: ScenarioContinuousEffectDuration;
    /** CR 205.1a (issue #3809) — replaces only the creature types. Timed
     *  sets only, as the engine's record has it. */
    family?: "creature";
};

/** Issue #12715 — one row of the CR 205.4a supertype ledger, without its
 *  timestamp. */
export type ScenarioSupertypeChange = {
    add?: CardSupertype[];
    remove?: CardSupertype[];
};

/** What the validator accepts on the write path. */
type ScenarioCardOverlaysValidated = Infer<
    typeof scenarioCardOverlaysValidator
>;

/** Compile-time lock between the validator and its type, both directions
 *  (the cast-route lock's reason). */
export type ScenarioCardOverlaysValidatorLock = [
    AssertTrue<
        ScenarioCardOverlaysValidated extends ScenarioCardOverlays
            ? true
            : false
    >,
    AssertTrue<
        ScenarioCardOverlays extends ScenarioCardOverlaysValidated
            ? true
            : false
    >,
    AssertTrue<
        [
            | Exclude<
                  keyof ScenarioCardOverlaysValidated,
                  keyof ScenarioCardOverlays
              >
            | Exclude<
                  keyof ScenarioCardOverlays,
                  keyof ScenarioCardOverlaysValidated
              >,
        ] extends [never]
            ? true
            : false
    >,
];

/**
 * CR 601.2b (issue #10405) — how the declared stack treats each marker of
 * `CastModeMarkers`, the cast commit's own list of what an announced cast
 * mode makes of the item. Exhaustive (`satisfies Record<…>`), so a marker
 * added there reds `tsc` here until it is decided:
 *
 *  - `flag` — stamped on the stack item as a bare boolean and read at
 *    resolution. A `spell` entry declares it under the same name, the lowering
 *    carries it, the rebuild stamps it back.
 *  - `characteristic` — the mode rewrites the item's characteristics
 *    (CR 702.103b bestow, 702.37c morph, 716.3b adventure, 709.3b split half,
 *    712.6e modal back face). Not a field: each is its own lowering question,
 *    and until one is answered its residue still refuses the stack.
 */
const CAST_MODE_MARKER_LOWERING = {
    evoked: "flag",
    dashed: "flag",
    warped: "flag",
    impended: "flag",
    overloaded: "flag",
    bestowed: "characteristic",
    morphed: "characteristic",
    castAsAdventure: "characteristic",
    castAsSplitHalf: "characteristic",
    castAsModalBack: "characteristic",
} as const satisfies Record<keyof CastModeMarkers, "flag" | "characteristic">;

/** A flag-shaped cast-mode marker a `spell` stack entry can declare. */
export type ScenarioCastModeFlag = {
    [K in keyof typeof CAST_MODE_MARKER_LOWERING]: (typeof CAST_MODE_MARKER_LOWERING)[K] extends "flag"
        ? K
        : never;
}[keyof typeof CAST_MODE_MARKER_LOWERING];

/** Every {@link ScenarioCastModeFlag}, derived from the exhaustive table —
 *  the one list the lowering, the rebuild and the normalizer iterate. */
export const SCENARIO_CAST_MODE_FLAGS: readonly ScenarioCastModeFlag[] = (
    Object.keys(CAST_MODE_MARKER_LOWERING) as (keyof CastModeMarkers)[]
).filter(
    (marker): marker is ScenarioCastModeFlag =>
        CAST_MODE_MARKER_LOWERING[marker] === "flag"
);

/**
 * The bare-boolean stack-departure records a SPELL item carries, which are
 * not cast modes (`CastModeMarkers`) but are read as the spell leaves the
 * stack. A `spell` entry declares each under the same name, the lowering
 * carries it, the rebuild stamps it back; like a cast mode, only `true` is
 * ever lowered.
 *
 *  - `exileAnyTimeLeavesStack` — CR 702.34a / 702.133a / 702.180a: a spell
 *    cast with flashback, jump-start or harmonize is exiled instead of going
 *    anywhere else whenever it would leave the stack (countered, fizzled,
 *    bounced).
 *  - `exileOnResolve` — the resolution branch of the same rule, and the
 *    CR 614.1a "if that spell would be put into your graveyard, exile it
 *    instead" rider a graveyard grant stamps at cast commit.
 *  - `castSpellInGraveyard` — the card reached a graveyard from the stack
 *    before (it was cast, resolved and is now cast again from there). The
 *    flag rides the card off the graveyard and is cleared or re-stamped as it
 *    next leaves the stack; the evaluator's curve term reads it.
 *  - `foretold` — CR 702.143c: the spell was a foretold card before it was
 *    cast, whatever it was cast for. Stamped at cast commit and cleared as the
 *    spell leaves the stack.
 */
export const SCENARIO_SPELL_DEPARTURE_FLAGS = [
    "exileAnyTimeLeavesStack",
    "exileOnResolve",
    "castSpellInGraveyard",
    "foretold",
] as const;

/** A stack-departure record a `spell` stack entry can declare. */
export type ScenarioSpellDepartureFlag =
    (typeof SCENARIO_SPELL_DEPARTURE_FLAGS)[number];

/**
 * The bare-boolean cast riders a SPELL item carries beside its cast mode and
 * its departure records: each stamped at cast commit, read at resolution or by
 * a counter, and gone with the item. A `spell` entry declares each under the
 * same name; only `true` is ever lowered.
 *
 *  - `buybackPaid` — CR 702.27a: the spell goes to its owner's hand instead
 *    of the graveyard as it resolves.
 *  - `reboundFromHand` — CR 702.88a: the spell was cast from hand, so it is
 *    exiled as it resolves and rebounds at its caster's next upkeep.
 *  - `dynamicCantBeCountered` — CR 106.6: mana with a "can't be countered"
 *    rider was spent on it.
 *  - `dynamicHasteFromMana` — CR 106.6: mana with a haste rider was spent on
 *    this creature spell; the permanent it becomes gains haste.
 */
export const SCENARIO_SPELL_RIDER_FLAGS = [
    "buybackPaid",
    "reboundFromHand",
    "dynamicCantBeCountered",
    "dynamicHasteFromMana",
] as const;

/** A bare-boolean cast rider a `spell` stack entry can declare. */
export type ScenarioSpellRiderFlag =
    (typeof SCENARIO_SPELL_RIDER_FLAGS)[number];

/** One seat's slice of `ScenarioSpec.turnHistory` (issue #12463). See
 *  `scenarioSeatTurnHistoryValidator`. */
export type ScenarioSeatTurnHistory = {
    spellColorsCastThisTurn?: Color[][];
    spellRecordsCastThisTurn?: { cardId: string; subtypes: string[] }[];
    spellTypesCastThisTurn?: Partial<Record<CardType, number>>;
    lifeLostThisTurn?: number;
    nontokenCreaturesToGraveyardThisTurn?: number;
    creaturesDiedUnderControlThisTurn?: number;
    creaturesExiledUnderControlThisTurn?: number;
    leftGraveyardThisTurn?: number;
    cardsPutIntoGraveyardThisTurn?: number;
    cardsDiscardedThisTurn?: number;
    sacrificedThisTurn?: { types: CardType[]; subtypes: string[] }[];
    enteredUnderControlThisTurn?: {
        types: CardType[];
        subtypes: string[];
        count: number;
    }[];
    equipActivationsThisTurn?: number;
    spellsWarpedThisTurn?: number;
    manaSpentOnSpellsThisTurn?: number;
    hasDrawnFromEmpty?: boolean;
    keywordsUntilEndOfTurn?: string[];
};

/** `ScenarioSpec.turnHistory` (issue #12463). See
 *  `scenarioTurnHistoryValidator`. */
export type ScenarioTurnHistory = {
    me?: ScenarioSeatTurnHistory;
    opp?: ScenarioSeatTurnHistory;
    speedTriggeredOnTurn?: number;
    lastSpellCastColors?: Color[];
};

export type ScenarioSpec = {
    cards: ScenarioCard[];
    phase?: string;
    landCount?: number;
    /** Both seats' library is reset to this many filler basics (coloured by
     *  the placed cards) BEFORE the `cards` placement, which then adds each
     *  `zone: "library"` entry at its `position` in that pile. Unset:
     *  the library is NOT rebuilt — whatever the base state's dealt deck
     *  left after the opening hand stays, and `zone: "library"` entries are
     *  spliced into it (the Blade base deck's Plains, a live game's real
     *  deck). A spec wanting a library of named cards only sets
     *  `libraryCount: 0`. */
    libraryCount?: number;
    /** CR 400.2 (issue #3452) — cards a seat holds whose IDENTITY is unknown,
     *  rebuilt as the opaque placeholders (`PLACEHOLDER_CARD_ID`) the Bot's
     *  own search ran on. The hand is a hidden zone, so a capture taken from
     *  one seat's view can COUNT the other's hand but never name it, and a
     *  spec names cards by name. ADDED to whatever `cards` places in the same
     *  hand. Unlike `libraryCount`'s filler basics these are not a stand-in:
     *  a placeholder has no `CardDefinition`, so it can never be cast or
     *  targeted, and it values exactly as the lowered position valued it.
     *  Loadable by anything that EVALUATES the rebuilt position; refused by
     *  the two loaders that persist one into a live game
     *  (`assertLoadableIntoLiveGame`). */
    hiddenHand?: { me?: number; opp?: number };
    /** CR 701.23a — the seats whose library is EXACTLY their `zone:
     *  "library"` entries, in entry order: cleared before the placement, so
     *  neither `libraryCount`'s filler basics nor the base state's deck
     *  remain. What a lowered whole-library search carries: the searcher
     *  looks at every card of that library, so a rebuilt library holding any
     *  other card would offer a search answer the position never had. */
    namedLibrary?: { me?: boolean; opp?: boolean };
    turn?: number;
    markLastDrawn?: boolean;
    rngSeed?: number;
    poison?: { me?: number; opp?: number };
    /** CR 702.179b — seed a seat's speed; absent leaves that player with none. */
    speed?: { me?: number; opp?: number };
    /** CR 702.195b — seed an enduring story (Storied) on a seat; absent
     *  leaves that player without one. */
    enduringStory?: { me?: boolean; opp?: boolean };
    /** CR 119.1 (issue #2147) — seed starting life totals, so a scenario can
     *  pin a life-dependent decision (chump-block vs. race, a lethal check)
     *  instead of opening at the default 20. */
    life?: { me?: number; opp?: number };
    /** CR 122.1 (issue #1969) — seed experience counters on a player, so a
     *  scenario can start at the SCALING state a card's "for each experience
     *  counter you have" reads (Otharri, Suns' Glory). */
    experience?: { me?: number; opp?: number };
    /** CR 107.14 — seed energy counters on a player, so a scenario can start
     *  with the pool a "pay any amount of {E}" choice draws from (Galvanic
     *  Discharge) instead of an empty one. */
    energy?: { me?: number; opp?: number };
    /** CR 305.2 / 305.2a (issue #3446) — lands this seat has already played
     *  this turn. Omitted means none: the builder CLEARS the tally like the
     *  other per-turn ones (the `drawnThisTurn` precedent, issue #3240), so a
     *  spec written before this field keeps rebuilding a board with the land
     *  drop available. */
    landsPlayed?: { me?: number; opp?: number };
    /** CR 305.2 / 514.2 — extra land plays a resolved effect granted this
     *  seat for the rest of the turn (`GameState.extraLandDropsThisTurn`,
     *  summed per seat). Omitted means none: the builder clears the engine
     *  list, so a spec written before this field rebuilds the one-drop turn
     *  it always did. */
    extraLandDropsThisTurn?: { me?: number; opp?: number };
    /** CR 305.1 / 101.2 / 514.2 — this seat can't play lands this turn
     *  (`GameState.cannotPlayLandsThisTurn`). Cleared by the builder like
     *  the extra drops, so omitted means "no restriction". */
    cannotPlayLandsThisTurn?: { me?: boolean; opp?: boolean };
    /** CR 601.2i (issue #3449) — spells THIS SEAT has cast during the current
     *  turn (`PlayerState.spellsCastThisTurn`, the per-player counterpart of
     *  the storm tally): what a "whenever you cast your second spell each
     *  turn" trigger reads — Ledger Shredder, whose effect is the
     *  CR 701.50 connive keyword. */
    spellsCastThisTurn?: { me?: number; opp?: number };
    /** CR 118.9 (issue #3449) — spells THIS SEAT has cast during the whole
     *  game (`PlayerState.spellsCastThisGame`, never reset). Gates a COST and
     *  therefore legality: Once Upon a Time is free only while it is 0. */
    spellsCastThisGame?: { me?: number; opp?: number };
    /** CR 702.40a (issue #3449) — Storm's count of spells cast by ANY player
     *  this turn (`GameState.spellsCastThisTurn`). Kept as its own field
     *  rather than derived from the per-seat pair above: the engine tallies
     *  the two separately. */
    stormCount?: number;
    /** CR 120.3a (issue #3453) — damage already dealt to each seat this turn
     *  (`GameState.damageDealtToPlayerThisTurn`), what Simulacrum's "equal to
     *  the damage dealt to you this turn" reads. */
    damageDealtToPlayerThisTurn?: { me?: number; opp?: number };
    /** CR 120.3a (issue #3453) — the same tally narrowed to ARTIFACT sources
     *  (`GameState.artifactDamageToPlayerThisTurn`), read by Reverse
     *  Polarity. Tallied separately by the engine, so lowered separately. */
    artifactDamageToPlayerThisTurn?: { me?: number; opp?: number };
    /** CR 119.3 (issue #3453) — life each seat has GAINED this turn
     *  (`GameState.lifeGainedThisTurn`), the retrospective half of the
     *  lifegain-payoff family: "if you gained life this turn" (CR 603.4). */
    lifeGainedThisTurn?: { me?: number; opp?: number };
    /** CR 700.4 (issue #3453) — creatures that have died this turn, any
     *  controller (`GameState.deathsThisTurn`, Scavenging Ghoul). */
    deathsThisTurn?: number;
    /** Permanents put into any graveyard from the battlefield this turn, tokens
     *  included (`GameState.permanentsToGraveyardThisTurn`, Gravestorm,
     *  CR 702.69a). */
    permanentsToGraveyardThisTurn?: number;
    /** CR 508.1a (issue #3453) — whether any player has declared an attacker
     *  this turn (`GameState.creatureAttackedThisTurn`), read by "if no
     *  creatures attacked this turn" (Keldon Twilight). */
    creatureAttackedThisTurn?: boolean;
    /** CR 508.1c (issue #3450) — Arboria's per-seat turn history: a qualifying
     *  action is casting a spell or putting a nontoken permanent onto the
     *  battlefield. Omitted means neither seat took one: the builder CLEARS
     *  both flags like the other per-turn tallies (the `landsPlayed`
     *  precedent, issue #3446). On the verdict/blade path, which rebuilds
     *  onto a fresh base state, that leaves an older spec rebuilding exactly
     *  the board it always did; on `debugSetupScenario`, which rebuilds onto
     *  the LIVE game, it is a deliberate change — such a spec used to
     *  INHERIT that game's Arboria history, which is the bug this closes. */
    qualifyingActionThisTurn?: { me?: boolean; opp?: boolean };
    /** CR 508.1c (issue #3450) — the frozen value of the above from a seat's
     *  most recently completed turn. This is the one Arboria READS: false or
     *  absent on the defender and no attack against them is legal. */
    qualifyingActionLastTurn?: { me?: boolean; opp?: boolean };
    /** CR 500.1 / 500.7 (issue #3450) — turns this seat has taken
     *  (`PlayerState.turnsTaken`). Roughly HALF of `turn` in normal
     *  two-player play — the global counter advances every turn, this one
     *  only on the seat's own — with extra turns (CR 500.7) and skipped
     *  turns (CR 614.10) pulling them further apart. Always lowered
     *  explicitly, like `life`: the builder does NOT clear it, so an absence
     *  would inherit the loaded game's count. */
    turnsTaken?: { me?: number; opp?: number };
    /** CR 103.5 — mulligans this seat had taken when it decided on its opening
     *  hand. A RECORD for the mulligan question, whose hand and deck are the
     *  same cards whatever was thrown back before them; the Playbook's
     *  mulligan path reads it (`mulliganSpotOf`). The builder does not: it
     *  opens no mulligan window, so a loaded scenario is a game already begun
     *  and nothing in one reads the count. Omitted means none was recorded. */
    mulligansTaken?: { me?: number; opp?: number };
    /** Revolt, an ability word (CR 207.2c) — a permanent this seat controlled
     *  left the battlefield this turn
     *  (`PlayerState.permanentYouControlledLeftThisTurn`). Gates a cost and a
     *  mode (Fatal Push). Cleared by the builder like the qualifying-action
     *  flags, so omitted means "nothing has left". */
    revolt?: { me?: boolean; opp?: boolean };
    /** Landfall, an ability word (CR 207.2c) — a land entered the
     *  battlefield under this seat's control this turn
     *  (`PlayerState.landEnteredUnderYourControlThisTurn`). Read by the
     *  `landEnteredThisTurn` predicate. Cleared by the builder after
     *  placement, so omitted means "no land has entered". */
    landfall?: { me?: boolean; opp?: boolean };
    /** Issue #12463 — the per-turn history ledgers (spells cast by colour and
     *  type, life lost, nontoken creatures died, graveyard departures, Equip
     *  activations, warped spells, mana expended, the speed trigger's turn).
     *  See the validator's own note. */
    turnHistory?: ScenarioTurnHistory;
    /** CR 102.1 (issue #3454) — whose turn the position is. Omitted leaves the
     *  base state's turn holder untouched, which is what every spec written
     *  before this field meant. */
    activePlayer?: "me" | "opp";
    /** CR 103.1 — the starting player, the seat that took the game's first
     *  turn (`GameState.startingPlayerId`): who is on the play. Omitted means
     *  unknown — the builder CLEARS the base game's own, and a reader falls
     *  back to inferring it from the turn counts. */
    startingPlayer?: "me" | "opp";
    /** CR 724.1 (issue #8446, ADR 0181) — an ACTIVE Turn Control: for the turn
     *  in progress, `controller` makes every choice and decision of
     *  `controlled` (CR 724.5). Coherence is the author's, as for `phase`:
     *  the rules make a control active only during the controlled seat's own
     *  turn, so pair it with `activePlayer`. Omitted means none — the builder
     *  CLEARS any control the base state carried. */
    turnControl?: { controlled: "me" | "opp"; controller: "me" | "opp" };
    /** CR 117.1 (issue #3454) — who holds priority. Omitted gives it to the
     *  active player, the pre-#3454 behaviour. `activePlayer: "opp"` with
     *  `priority: "me"` is the shape an instant-speed decision on the
     *  opponent's turn needs (holding up removal, a combat trick). */
    priority?: "me" | "opp";
    /** CR 117.4 (issue #3454) — passes already banked in this priority round.
     *  Omitted means 0, the pre-#3454 behaviour. */
    passCount?: number;
    /** CR 508.1 / 509.1 (issue #3458) — a combat already DECLARED: who is
     *  attacking, who is blocking whom, whether each declaration is locked in,
     *  and the per-turn attacked/blocked record that outlives the combat
     *  object itself. Omitted means the pre-#3458 behaviour — no combat at all
     *  beyond the empty, unconfirmed object `phase: "DECLARE_ATTACKERS"` seeds
     *  on its own.
     *
     *  Names are PRESENTED card names (the `attachedTo` convention) and a
     *  repeated name names a second instance; attackers are matched on the
     *  active player's battlefield (CR 508.1a) and blockers on the defending
     *  player's (CR 509.1a). `blocking` indexes into `attackers`, the one edge
     *  a name cannot be exact about when two identical creatures attack. */
    combat?: {
        attackers?: ScenarioCombatantRef[];
        confirmed?: boolean;
        blockers?: { blocker: ScenarioCombatantRef; blocking: number[] }[];
        blockersConfirmed?: boolean;
        /** CR 508.1b — the attackers attacking a planeswalker or a battle:
         *  `attacker` indexes the attacker slots, `target` (+ `nth`) names the
         *  permanent on the defending player's battlefield. No entry means
         *  the attacker attacks the player. */
        attackTargets?: ScenarioAttackTarget[];
        /** CR 506.4 / 400.7 (issue #10120) — the slots of combatants that
         *  LEFT THE BATTLEFIELD during this combat, which the record keeps
         *  under an id no object answers to. A departed attacker's `slot` is
         *  its index among the attacker slots — `attackers` with the departed
         *  ones inserted — and `blocking`, here and in `blockers`, indexes
         *  that list. `now` names the card the combatant was, wherever it
         *  sits; omitted for a token that ceased to exist (CR 111.7). */
        departed?: {
            attackers?: ScenarioDepartedAttacker[];
            blockers?: ScenarioDepartedBlocker[];
        };
        /** CR 508.1g / 701.43a — the exerted attackers, by attacker slot. */
        exerted?: number[];
        /** CR 508.1g / 702.154a — the chosen enlist costs. */
        enlists?: ScenarioEnlist[];
        /** CR 509.1a — the blocker selected and not yet assigned. */
        pendingBlocker?: ScenarioCombatantRef;
        /** CR 508.1g / 508.1h — a parked attack cost; the owed amount is
         *  re-derived from the board. */
        attackTax?: ScenarioAttackTax;
        /** CR 702.22c — the attacking bands, as lists of attacker slots. */
        bands?: number[][];
        /** CR 510.1 — an open combat damage assignment. */
        damage?: ScenarioOpenDamage;
        /** CR 506.4 / 508.4 — creatures that attacked/blocked this turn, the
         *  complete list per SEAT (both seats can hold a Grizzly Bears that
         *  attacked, which a flat list could not tell apart). Not implied by
         *  the declaration above in either direction. */
        attackedThisTurn?: {
            me?: ScenarioCombatantRef[];
            opp?: ScenarioCombatantRef[];
        };
        blockedThisTurn?: {
            me?: ScenarioCombatantRef[];
            opp?: ScenarioCombatantRef[];
        };
    };
    /** CR 106.4 (issue #3460) — unspent floating mana per seat, keyed by the
     *  engine's own colour keys with zero entries omitted. Omitted means both
     *  pools are empty: the builder CLEARS them like the other per-turn state
     *  (the `landsPlayed` precedent, issue #3446), because a pool empties at
     *  the end of every step and phase and a scenario places a position rather
     *  than replaying the turn that reached it. */
    manaPool?: { me?: Record<string, number>; opp?: Record<string, number> };
    /** CR 106.6 (issue #3460) — the restricted half of the pool above, one
     *  entry per unit. Cleared and re-seeded exactly like `manaPool`; a unit
     *  whose permission is keyed to a card INSTANCE (Ice Cauldron's
     *  `castableCardId`) is reported by `specFromState` rather than lowered,
     *  because a rebuild reassigns every instance id. */
    restrictedMana?: {
        me?: ScenarioRestrictedMana[];
        opp?: ScenarioRestrictedMana[];
    };
    /** CR 601.3b — the cast-timing flash grants in force, grantee by seat.
     *  Omitted means none, and the builder seeds nothing. */
    castTimingFlashGrants?: ScenarioCastTimingFlashGrant[];
    /** CR 113.1b — the activated abilities granted to a player until a
     *  duration. See `scenarioGrantedAbilityValidator`. */
    grantedAbilities?: ScenarioGrantedAbility[];
    /** CR 114.2 — the emblems in each seat's command zone, in creation
     *  order. See `scenarioEmblemValidator`. */
    emblems?: ScenarioEmblem[];
    /** CR 726.1 — the seat that is the monarch; omitted means no monarch. */
    monarch?: "me" | "opp";
    /** CR 726.3 / 610.3b — the crown-change count; omitted means 0. */
    monarchCrownings?: number;
    /** CR 726.3 / 610.3 — the "until an opponent becomes the monarch"
     *  watches. See `scenarioMonarchReturnWatchValidator`. */
    monarchReturnWatch?: ScenarioMonarchReturnWatch[];
    /** CR 732.1 — day or night; omitted means neither. */
    dayNight?: "day" | "night";
    /** CR 702.131c — the seats that have the city's blessing. */
    cityBlessing?: { me?: boolean; opp?: boolean };
    /** CR 601.3 / 514.2 — the "can't cast spells this turn" locks. See
     *  `scenarioCastLockValidator`. */
    cannotCastSpellsThisTurn?: ScenarioCastLock[];
    /** CR 602.5 / 514.2 — the seats that can't activate non-mana abilities
     *  this turn. */
    cannotActivateAbilitiesThisTurn?: { me?: boolean; opp?: boolean };
    /** CR 611.2c / 101.2 / 514.2 — the seats whose spells can't be countered
     *  this turn. */
    spellCounterImmunityThisTurn?: { me?: boolean; opp?: boolean };
    /** CR 611.2a — the seats owed "the next spell you cast this turn can't be
     *  countered". */
    nextSpellCounterImmunityThisTurn?: { me?: boolean; opp?: boolean };
    /** CR 702.16b / 702.16e — the seats with protection from everything
     *  until their next turn. */
    playerProtectionFromEverything?: { me?: boolean; opp?: boolean };
    /** CR 611.2a — the player restrictions with no object to carry them. See
     *  `scenarioPlayerRestrictionValidator`. */
    playerRestrictions?: ScenarioPlayerRestriction[];
    /** CR 402.2 — each seat's maximum hand size override. */
    maxHandSizeOverride?: {
        me?: number | "unlimited";
        opp?: number | "unlimited";
    };
    /** CR 117.3c / 117.4 — the caster whose pass the engine takes when the
     *  response window returns. See `scenarioClientAutomationFields`. */
    singleShotAutoPass?: "me" | "opp";
    /** CR 733.1a — the seats passing for the rest of the turn, in order. */
    autoPassPlayers?: ("me" | "opp")[];
    /** CR 733.1a — the seats whose Pass Turn waits for their next priority. */
    queuedEndTurn?: ("me" | "opp")[];
    /** CR 733.1a — the armed Pass Until Action intents. See
     *  `scenarioPassUntilActionValidator`. */
    passUntilAction?: ScenarioPassUntilAction[];
    /** CR 733.1a — the queued Pass Until Action intents. */
    queuedPassUntilAction?: ScenarioPassUntilAction[];
    /** CR 614.1a — each seat's "may … instead" opt-outs. */
    playerPreferences?: { me?: PlayerPreferences; opp?: PlayerPreferences };
    /** Each seat's Phase Stops (ADR 0077). */
    seatSkipPrefs?: { me?: PhaseSkipPrefs; opp?: PhaseSkipPrefs };
    /** CR 603.3b / 404.3 — the seats whose orderings the engine answers. */
    autoOrderSeats?: ("me" | "opp")[];
    /** CR 601.3 / 514.2 — the player-wide graveyard permissions of this turn.
     *  See `scenarioGraveyardPlayPermissionValidator`. */
    graveyardPlayPermissionThisTurn?: ScenarioGraveyardPlayPermission[];
    /** CR 601.3 / 514.2 — the once-per-turn ones already used. See
     *  `scenarioGraveyardPermissionUseValidator`. */
    graveyardPlayPermissionUsesThisTurn?: ScenarioGraveyardPermissionUse[];
    /** CR 400.11b / 514.2 — each seat's plays from outside the game left. */
    outsideGamePlaysThisTurn?: { me?: number; opp?: number };
    /** CR 610.3 / 603.7a — the exile-and-return records in force. See
     *  `scenarioExileHeldValidator`. */
    exileHeld?: ScenarioExileHeld[];
    /** CR 603.7a — the delayed triggered abilities waiting for their event.
     *  See `scenarioDelayedTriggerValidator`. */
    delayedTriggers?: ScenarioDelayedTrigger[];
    /** CR 603.7 / 514.2 — the seats holding a turn-scoped trigger grant this
     *  turn. Omitted means none. */
    turnScopedTriggerGrants?: ("me" | "opp")[];
    /** CR 603.7 / 514.2 — the turn-scoped lifegain watches in force. See
     *  `scenarioDamageTriggeredLifegainValidator`. */
    damageTriggeredLifegain?: ScenarioDamageTriggeredLifegain[];
    /** CR 615 / 614 — the shields standing on the game. See
     *  `scenarioDamageShieldsValidator`. */
    damageShields?: ScenarioDamageShields;
    /** CR 508.1 / 509.1 — the rules about attacking and blocking standing on
     *  the game. See `scenarioCombatRulesValidator`. */
    combatRules?: ScenarioCombatRules;
    /** CR 500.7 / 500.8 / 504.1 / 614.10 — the extra turns and phases, the
     *  skipped draw step and turns standing on the game. See
     *  `scenarioTurnStructureValidator`. */
    turnStructure?: ScenarioTurnStructure;
    /** CR 601.2f / 609.4b / 614.1a — the effects that change what a spell
     *  costs or what mana pays for it. See `scenarioManaModifiersValidator`. */
    manaModifiers?: ScenarioManaModifiers;
    /** CR 611.2a / 613 (issue #3488) — the Continuous Effects Registry entries
     *  a RESOLVED spell or ability left behind, the only provenance no rebuild
     *  can re-derive: a `source` entry comes back from
     *  `beginApplyingStaticEffects` walking the battlefield and a `counter`
     *  entry from `applyKeywordCounterGrant` over the counters `cards` already
     *  carries, but a `duration` / `indefinite` entry's spell has left the
     *  board. Omitted means none, and the builder seeds nothing — which is
     *  what every spec written before this field meant. */
    continuousEffects?: ScenarioContinuousEffect[];
    /** CR 405.1 / 601.2 / 602.2a (issue #3513) — the objects in flight,
     *  BOTTOM-UP: index 0 is the bottom of the stack and the last entry is the
     *  one that resolves first (CR 608.1). Omitted means an empty stack, which
     *  is what every spec written before this field meant. Declared, never
     *  replayed (ADR 0127), and loadable into a LIVE game since issue #3515 —
     *  the loaders refuse only a built board nobody can act in
     *  (`assertLiveGameCanContinue`). */
    stack?: ScenarioStackItem[];
    /** CR 603.3d / 601.2c — a trigger on the declared stack is announcing its
     *  targets. See the validator's own note. */
    triggerTargetAnnouncement?: boolean;
    /** CR 305.1 / 614.12a — a land entry in progress. See the validator's own
     *  note. */
    landEntry?: ScenarioLandEntry;
    companion?: { name: string; owner?: "me" | "opp"; used?: boolean };
    /** CR 400.11a — cards each seat owns outside the game (`owner` defaults
     *  to `"me"`), seeded into `PlayerState.outsideGame`. Omitted = none. */
    outsideGame?: { name: string; owner?: "me" | "opp" }[];
};

/** The validator's own field names — the WRITE-path shape, which is what a
 *  saved row is checked against. */
type ValidatorSpecKey = keyof typeof scenarioSpecValidator.fields;

/**
 * Compile-time mirror between `scenarioSpecValidator` and `ScenarioSpec`: the
 * `satisfies` reds `tsc` when the TYPE gains a spec-level field the validator
 * does not declare, which is exactly the drift that would make the two
 * exhaustiveness guards below vacuous (they would sweep a key list that is
 * missing the new field and report full coverage).
 */
const SCENARIO_SPEC_KEY_PRESENCE = Object.fromEntries(
    Object.keys(scenarioSpecValidator.fields).map((key) => [key, true])
) as Record<ValidatorSpecKey, true> satisfies Record<keyof ScenarioSpec, true>;

/**
 * Every SPEC-LEVEL key, derived from the write-path validator rather than
 * hand-listed (issue #3463). Two surfaces must stay exhaustive over it — the
 * admin form (`src/components/debug/scenario-spec-ownership.ts`) and the LLM
 * generator's JSON schema (`convex/debugScenarioGenerator.core.ts`) — and both
 * guards key on THIS list, so a field added to the validator without a home in
 * either surface reds a test instead of silently becoming untypeable in the
 * form and ungeneratable by the model.
 */
export const SCENARIO_SPEC_KEYS = Object.keys(
    SCENARIO_SPEC_KEY_PRESENCE
) as (keyof ScenarioSpec)[];

// ---- Battlefield counter resolution ----------------------------------------

/** The engine's canonical loyalty-counter key (CR 306.5b). Loyalty lives in the
 *  same generic `counters` map as +1/+1 etc., under this exact lowercase key —
 *  the loyalty badge (`loyalty-badge.tsx`), damage removal
 *  (`removeLoyaltyForDamage`) and the zero-loyalty SBA (`checkZeroLoyaltySBA`)
 *  all read `counters["loyalty"]`. */
export const LOYALTY_COUNTER = "loyalty";

/**
 * The engine key for a free-text scenario counter type (issue #7691). The
 * engine keys counters by lowercase name (`counters["ice"]`,
 * `counters["loyalty"]`), so a key made only of letters is lower-cased. Any
 * other key is kept verbatim: `+1/+1` has no case, and an engine-internal
 * marker a captured position carries (Chrome Mox's `imprint-G`) is
 * case-significant.
 */
export function canonicalScenarioCounterKey(type: string): string {
    return /^[A-Za-z]+$/.test(type) ? type.toLowerCase() : type;
}

/**
 * Resolve the counters a scenario places on a BATTLEFIELD card into the engine's
 * canonical shape. Two corrections over the raw spec record:
 *
 *  1. **Counter key canonicalization** (`canonicalScenarioCounterKey`). The
 *     editor's counter *type* is free text, so any case variant of a counter
 *     name ("Loyalty", "Ice") is folded onto the lowercase key the engine
 *     reads — otherwise the value is an inert counter no rule reads (issue
 *     #7691: Dark Depths seeded `{ Ice: 8 }` read 0 ice counters).
 *  2. **Planeswalker starting loyalty (CR 306.5b).** A planeswalker placed by
 *     the scenario builder bypasses the normal ETB path (`gre/state.ts`), which
 *     is where a walker is seeded with loyalty counters equal to its printed
 *     starting loyalty. So when the spec sets no explicit loyalty counter, seed
 *     the printed `loyalty` — otherwise the walker enters at 0 and the
 *     zero-loyalty SBA sweeps it immediately.
 *
 * Returns `undefined` when there are no counters to place, so the caller leaves
 * the instance's `counters` field unset (the builder's minimal shape).
 */
export function resolveScenarioBattlefieldCounters(
    rawCounters: Record<string, number> | undefined,
    pw: { isPlaneswalker: boolean; printedLoyalty?: number }
): Record<string, number> | undefined {
    const counters: Record<string, number> = {};
    for (const [type, n] of Object.entries(rawCounters ?? {})) {
        counters[canonicalScenarioCounterKey(type)] = n;
    }
    if (
        pw.isPlaneswalker &&
        (counters[LOYALTY_COUNTER] ?? 0) <= 0 &&
        pw.printedLoyalty !== undefined &&
        pw.printedLoyalty > 0
    ) {
        counters[LOYALTY_COUNTER] = pw.printedLoyalty;
    }
    return Object.keys(counters).length > 0 ? counters : undefined;
}

// ---- Disposable / promotable policy (issue #772, ADR 0044) -----------------

/**
 * Schema-drift tag stamped onto GOLDEN rows only (ADR 0044: "only the few golden
 * rows warrant a version tag"). Bump this whenever the persisted spec shape
 * changes in a way a long-lived curated row should be re-checked against — a
 * golden row carrying an older version signals it predates the change. Ephemeral
 * rows are disposable, so they never carry (or need) the tag.
 */
export const SCENARIO_SCHEMA_VERSION = 1;

/**
 * Default number of ephemeral (non-golden) rows to KEEP per user during a
 * cleanup pass; older ephemeral rows beyond this bound are pruned. Golden rows
 * never count against the bound and are never pruned. Relocating the "too many
 * scenarios" problem into the DB on purpose — where it is bounded and prunable —
 * is the whole point (ADR 0044).
 */
export const EPHEMERAL_KEEP_BOUND = 25;

/** The row fields the pruning policy reads — a structural subset so the decision
 *  is pure and testable without a Convex `Doc`. */
export type PrunableScenarioRow<Id> = {
    _id: Id;
    golden?: boolean;
    createdAt: number;
};

/**
 * Pure cleanup policy (ADR 0044). Given a user's scenario rows, return the ids of
 * the EPHEMERAL rows to prune: golden rows are always kept (never returned);
 * ephemeral rows are kept newest-first up to `keep`, and every ephemeral row
 * beyond that bound is returned for deletion. Deterministic and side-effect-free
 * so the mutation is a thin wrapper the tests can drive directly.
 */
export function selectEphemeralIdsToPrune<Id>(
    rows: readonly PrunableScenarioRow<Id>[],
    keep: number = EPHEMERAL_KEEP_BOUND
): Id[] {
    const ephemeral = rows
        .filter((row) => row.golden !== true)
        .sort((a, b) => b.createdAt - a.createdAt);
    return ephemeral.slice(Math.max(0, keep)).map((row) => row._id);
}

// ---- DB-direct write path (issue #1453) ------------------------------------
//
// `seedScenarioDirect` (`convex/debugScenarios.ts`) is the DB-direct write
// path for agents (design doc 2026-07-21-db-direct-debug-scenarios-design.md):
// an agent writes ONE scenario straight to the DB. The insert-vs-patch
// decision below is the pure seam — mirrors `selectEphemeralIdsToPrune`'s
// structural-subset-row style — so it's unit-testable without a
// `convex-test` harness (this repo has none, see `debugScenarios.test.ts`).

/** The row fields the upsert decision reads — a structural subset so the
 *  decision is pure and testable without a Convex `Doc`. */
export type UpsertableScenarioRow<Id> = {
    _id: Id;
    label: string;
};

/** The insert-vs-patch decision `seedScenarioDirect` acts on. */
export type ScenarioUpsertDecision<Id> =
    | { action: "insert" }
    | { action: "patch"; id: Id };

/**
 * Pure upsert-by-label decision (issue #1453). Given the existing
 * `debugScenarios` rows and the label a direct write targets, decide whether
 * `seedScenarioDirect` should PATCH the existing same-label row (return its
 * id) or INSERT a new one — at most one row per label, so re-running a direct
 * write for the same scenario updates it in place instead of accumulating
 * duplicates. Deterministic and side-effect-free so the mutation is a thin
 * wrapper the tests can drive directly.
 */
export function selectScenarioUpsert<Id>(
    rows: readonly UpsertableScenarioRow<Id>[],
    label: string
): ScenarioUpsertDecision<Id> {
    const existing = rows.find((row) => row.label === label);
    return existing
        ? { action: "patch", id: existing._id }
        : { action: "insert" };
}

/**
 * `seedScenarioDirect`'s `golden` default (issue #1453): an agent-authored
 * scenario written direct-to-DB is a curated row by default — `golden`
 * defaults to `true` when the caller omits it, so it isn't pruned by
 * `cleanupEphemeralScenarios` before anyone loads it. Extracted as its own
 * one-line pure function so the default is asserted directly, the same way
 * the other decisions on this page are — no `convex-test` harness needed.
 */
export function resolveScenarioGolden(golden: boolean | undefined): boolean {
    return golden ?? true;
}

// ---- Retire on revert (issue #7702) ----------------------------------------
//
// A merged PR's preset scenario is seeded post-merge by `seedScenarioDirect`;
// when that PR is reverted its cards leave the catalogue and the row would
// throw on load. `retireScenariosByLabel` deletes it after the revert lands.

/** The structural subset of a row the retire decision reads. */
export type RetirableScenarioRow<Id> = {
    _id: Id;
    userId?: unknown;
};

/**
 * Pure retire decision (issue #7702). Which same-label rows the post-merge
 * retire of a reverted PR deletes, and which it keeps.
 *
 * THE GOLDEN QUESTION, decided here rather than left to chance. A seeded row
 * is golden BY DEFAULT (`resolveScenarioGolden`), so "skip golden" would skip
 * exactly the row the retire exists to remove. The axis that does separate
 * them is PROVENANCE: `seedScenarioDirect` writes an OWNERLESS row (no
 * `userId`), while a row an admin saved in the panel carries its author.
 * Ownerless rows are retired, golden or not; an authored row that happens to
 * share the label is KEPT and reported by the caller as a named warning — a
 * human curated it, and a revert has no business deleting it silently.
 */
export function selectRetirableScenarioIds<Id>(
    rows: readonly RetirableScenarioRow<Id>[]
): { retire: Id[]; kept: Id[] } {
    const retire: Id[] = [];
    const kept: Id[] = [];
    for (const row of rows) {
        if (row.userId === undefined) retire.push(row._id);
        else kept.push(row._id);
    }
    return { retire, kept };
}

// ---- Tolerant load helpers -------------------------------------------------

/** Issue #12463 — the tolerant read of one seat's turn history: every count
 *  a finite number, every colour and card type one the engine knows (an
 *  unknown one is dropped, never passed through to a reader that would
 *  match nothing). Undefined when nothing survives. */
function normalizeSeatTurnHistory(
    raw: unknown
): ScenarioSeatTurnHistory | undefined {
    if (!isRecord(raw)) return undefined;
    const seat: ScenarioSeatTurnHistory = {};
    if (Array.isArray(raw.spellRecordsCastThisTurn)) {
        seat.spellRecordsCastThisTurn = raw.spellRecordsCastThisTurn
            .filter(isRecord)
            .filter(
                (r) => typeof r.cardId === "string" && Array.isArray(r.subtypes)
            )
            .map((r) => ({
                cardId: r.cardId as string,
                subtypes: (r.subtypes as unknown[]).filter(
                    (s): s is string => typeof s === "string"
                ),
            }));
    }
    if (Array.isArray(raw.sacrificedThisTurn)) {
        seat.sacrificedThisTurn = raw.sacrificedThisTurn
            .filter(isTypeLineRow)
            .map(readTypeLineRow);
    }
    if (Array.isArray(raw.enteredUnderControlThisTurn)) {
        seat.enteredUnderControlThisTurn = raw.enteredUnderControlThisTurn
            .filter(isTypeLineRow)
            .flatMap((r) =>
                Number.isInteger(r.count) && (r.count as number) > 0
                    ? [{ ...readTypeLineRow(r), count: r.count as number }]
                    : []
            );
    }
    if (Array.isArray(raw.spellColorsCastThisTurn)) {
        const known = new Set<string>(MANA_COLORS);
        seat.spellColorsCastThisTurn = raw.spellColorsCastThisTurn
            .filter((entry): entry is unknown[] => Array.isArray(entry))
            .map((entry) =>
                entry.filter(
                    (c): c is Color => typeof c === "string" && known.has(c)
                )
            );
    }
    if (isRecord(raw.spellTypesCastThisTurn)) {
        const known = new Set<string>(CARD_TYPES);
        const types: Partial<Record<CardType, number>> = {};
        for (const [type, count] of Object.entries(
            raw.spellTypesCastThisTurn
        )) {
            const n = pickNumber(count);
            if (known.has(type) && n !== undefined) {
                types[type as CardType] = n;
            }
        }
        seat.spellTypesCastThisTurn = types;
    }
    for (const key of [
        "lifeLostThisTurn",
        "nontokenCreaturesToGraveyardThisTurn",
        "creaturesDiedUnderControlThisTurn",
        "creaturesExiledUnderControlThisTurn",
        "leftGraveyardThisTurn",
        "cardsPutIntoGraveyardThisTurn",
        "cardsDiscardedThisTurn",
        "equipActivationsThisTurn",
        "spellsWarpedThisTurn",
        "manaSpentOnSpellsThisTurn",
    ] as const) {
        set(seat, key, pickNumber(raw[key]));
    }
    // CR 704.5b — only `true` is a claim; the engine's unset is "no".
    if (raw.hasDrawnFromEmpty === true) seat.hasDrawnFromEmpty = true;
    set(
        seat,
        "keywordsUntilEndOfTurn",
        pickStringArray(raw.keywordsUntilEndOfTurn)
    );
    return Object.keys(seat).length > 0 ? seat : undefined;
}

/** Issue #12463 — the tolerant read of `turnHistory`. */
function normalizeTurnHistory(raw: unknown): ScenarioTurnHistory | undefined {
    if (!isRecord(raw)) return undefined;
    const history: ScenarioTurnHistory = {};
    set(history, "me", normalizeSeatTurnHistory(raw.me));
    set(history, "opp", normalizeSeatTurnHistory(raw.opp));
    set(history, "speedTriggeredOnTurn", pickNumber(raw.speedTriggeredOnTurn));
    if (Array.isArray(raw.lastSpellCastColors)) {
        const known = new Set<string>(MANA_COLORS);
        history.lastSpellCastColors = raw.lastSpellCastColors.filter(
            (c): c is Color => typeof c === "string" && known.has(c)
        );
    }
    return Object.keys(history).length > 0 ? history : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** One `{ types, subtypes }` row of a per-turn permanent record (CR 205.2a /
 *  205.3a), as `ScenarioSeatTurnHistory` carries it. */
function isTypeLineRow(value: unknown): value is Record<string, unknown> & {
    types: unknown[];
    subtypes: unknown[];
} {
    return (
        isRecord(value) &&
        Array.isArray(value.types) &&
        Array.isArray(value.subtypes)
    );
}

const KNOWN_CARD_TYPES: ReadonlySet<string> = new Set(CARD_TYPES);

function readTypeLineRow(row: { types: unknown[]; subtypes: unknown[] }): {
    types: CardType[];
    subtypes: string[];
} {
    return {
        types: row.types.filter(
            (t): t is CardType =>
                typeof t === "string" && KNOWN_CARD_TYPES.has(t)
        ),
        subtypes: row.subtypes.filter(
            (s): s is string => typeof s === "string"
        ),
    };
}

function pickString(value: unknown): string | undefined {
    return typeof value === "string" ? value : undefined;
}

function pickNumber(value: unknown): number | undefined {
    return typeof value === "number" && Number.isFinite(value)
        ? value
        : undefined;
}

function pickBoolean(value: unknown): boolean | undefined {
    return typeof value === "boolean" ? value : undefined;
}

/** Assign only when defined, so the resulting object carries ONLY known,
 *  present fields — undefined optionals are simply omitted (the builder
 *  applies its own defaults). */
function set<T extends object, K extends keyof T>(
    target: T,
    key: K,
    value: T[K] | undefined
): void {
    if (value !== undefined) target[key] = value;
}

/** A non-empty array of strings, or undefined — the tolerant read of every
 *  name list in the spec (issue #3458). A non-array, or an array with no
 *  usable entry, is an absence rather than an error (ADR 0044). */
function pickStringArray(value: unknown): string[] | undefined {
    if (!Array.isArray(value)) return undefined;
    const names = value.filter((entry): entry is string => {
        return typeof entry === "string";
    });
    return names.length > 0 ? names : undefined;
}

/** CR 506.4 (issue #3458) — the per-seat `{ me?, opp? }` pair of name lists the
 *  per-turn combat record uses, tolerantly read: a seat whose list normalizes
 *  to nothing is omitted, and a pair with neither seat left is an absence. */
function pickSeatNameLists(
    value: unknown
): { me?: string[]; opp?: string[] } | undefined {
    if (!isRecord(value)) return undefined;
    const pair: { me?: string[]; opp?: string[] } = {};
    set(pair, "me", pickStringArray(value.me));
    set(pair, "opp", pickStringArray(value.opp));
    return pair.me || pair.opp ? pair : undefined;
}

/** The per-seat pair the per-turn combat record uses, each list read by
 *  {@link pickCombatantRefs}; absent like {@link pickSeatNameLists}'s. */
function pickSeatCombatantRefs(
    value: unknown
): { me?: ScenarioCombatantRef[]; opp?: ScenarioCombatantRef[] } | undefined {
    if (!isRecord(value)) return undefined;
    const pair: { me?: ScenarioCombatantRef[]; opp?: ScenarioCombatantRef[] } =
        {};
    set(pair, "me", pickCombatantRefs(value.me));
    set(pair, "opp", pickCombatantRefs(value.opp));
    return pair.me || pair.opp ? pair : undefined;
}

/** CR 508.1a / 509.1a — one {@link ScenarioCombatantRef}, tolerantly read: a
 *  name, or a name with a non-negative integer `nth`; anything else is
 *  dropped. */
function pickCombatantRef(value: unknown): ScenarioCombatantRef | undefined {
    const name = pickString(value);
    if (name !== undefined) return name;
    if (!isRecord(value)) return undefined;
    const refName = pickString(value.name);
    const nth = pickNumber(value.nth);
    if (refName === undefined || nth === undefined) return undefined;
    if (!Number.isInteger(nth) || nth < 0) return undefined;
    return { name: refName, nth };
}

/** A combat name list, each entry read by {@link pickCombatantRef}; an empty
 *  result is an absence, like `pickStringArray`'s. */
function pickCombatantRefs(value: unknown): ScenarioCombatantRef[] | undefined {
    if (!Array.isArray(value)) return undefined;
    const refs = value
        .map((entry) => pickCombatantRef(entry))
        .filter((entry): entry is ScenarioCombatantRef => entry !== undefined);
    return refs.length > 0 ? refs : undefined;
}

/** CR 105.1 / 106.1b — the six mana types a pool key may name. A key outside
 *  them is not a colour the engine can ever SPEND: every payment path consults
 *  `MANA_COLORS`, so `{ Green: 5 }` would sit in the pool forever and render as
 *  mana the board cannot use. */
const SPENDABLE_COLORS = new Set<string>(MANA_COLORS);

/** CR 106.4 (issue #3460) — one seat's floating mana pool: a colour-keyed
 *  record of amounts, non-numeric values dropped (the `counters` precedent). An
 *  empty or malformed record is an absence, never an error (ADR 0044).
 *
 *  An unknown COLOUR key is dropped too, and that direction is deliberate: less
 *  mana than the row claims is a board the engine can actually reach, while
 *  keeping the key would seed unspendable mana — a pool that reads as 8 on a
 *  board that can spend 1. The builder is the loud half of the same rule (it
 *  throws), because a hand-written spec never passes through here. */
function pickManaRecord(value: unknown): Record<string, number> | undefined {
    if (!isRecord(value)) return undefined;
    const pool: Record<string, number> = {};
    for (const [color, amount] of Object.entries(value)) {
        if (!SPENDABLE_COLORS.has(color)) continue;
        const n = pickNumber(amount);
        if (n !== undefined) pool[color] = n;
    }
    return Object.keys(pool).length > 0 ? pool : undefined;
}

/** CR 702.33d / 601.2h — a stored per-key count record (a Kicker payment
 *  record, a mana-spent record), or `undefined` when it is not a record. Every
 *  key is kept, unlike {@link pickManaRecord}: the record is a fact about what
 *  was paid, never mana to seed, and an EMPTY one is kept too — "nothing was
 *  spent" is a value the engine stores. A non-number entry is dropped. */
function pickCountRecord(value: unknown): Record<string, number> | undefined {
    if (!isRecord(value)) return undefined;
    const record: Record<string, number> = {};
    for (const [key, amount] of Object.entries(value)) {
        const n = pickNumber(amount);
        if (n !== undefined) record[key] = n;
    }
    return record;
}

/** CR 106.6 (issue #3460) — one seat's restricted-mana units, read fail-CLOSED:
 *  every branch here drops the WHOLE UNIT rather than part of it, because a
 *  partial unit is the one outcome worse than no unit at all. A unit carrying
 *  neither a `restriction` nor a `castableCardId` is UNRESTRICTED mana
 *  (`restrictedUnitAllowsSpell` returns true for it — Arena of Glory's rider
 *  rides exactly such a unit), so keeping a unit whose restriction was
 *  unreadable would hand the rebuilt board mana spendable on ANYTHING: strictly
 *  more permissive than the row asked for, which is how a verdict gets filed on
 *  a board the judged seat never had.
 *
 *  So a unit is dropped when it is missing a colour or an amount, when its
 *  colour is not one the engine can spend, when its `restriction` is not a
 *  member the engine enforces (`SCENARIO_MANA_RESTRICTIONS`), or when it
 *  carries a `castableCardId` — an instance id, which no rebuild can honour and
 *  which `specFromState` refuses to lower for that reason. */
function pickRestrictedMana(
    value: unknown
): ScenarioRestrictedMana[] | undefined {
    if (!Array.isArray(value)) return undefined;
    const units: ScenarioRestrictedMana[] = [];
    for (const entry of value) {
        if (!isRecord(entry)) continue;
        const color = pickString(entry.color);
        const amount = pickNumber(entry.amount);
        if (color === undefined || amount === undefined) continue;
        if (!SPENDABLE_COLORS.has(color)) continue;
        // An instance-keyed permission (Ice Cauldron) survives no rebuild, and
        // silently promoting it to unrestricted mana is the fail-OPEN this
        // whole reader is shaped to avoid.
        if (entry.castableCardId !== undefined) continue;
        const unit: ScenarioRestrictedMana = { color, amount };
        const restriction = pickString(entry.restriction);
        if (restriction !== undefined) {
            if (!(SCENARIO_MANA_RESTRICTIONS as string[]).includes(restriction))
                continue;
            unit.restriction = restriction as ManaRestriction;
        }
        set(unit, "chosenCreatureType", pickString(entry.chosenCreatureType));
        set(
            unit,
            "cantBeCounteredRider",
            pickBoolean(entry.cantBeCounteredRider)
        );
        set(unit, "hasteRider", pickBoolean(entry.hasteRider));
        // CR 702.189a / 514.2 — the lifetimes the engine honours. Anything
        // else is dropped rather than promoted to "ordinary mana": a spec
        // claiming a duration the engine cannot keep would rebuild a board the
        // judged seat never had, the same fail-CLOSED this reader applies to
        // `restriction`.
        if (
            entry.persistsUntil === "end-of-combat" ||
            entry.persistsUntil === "end-of-turn"
        ) {
            unit.persistsUntil = entry.persistsUntil;
        }
        units.push(unit);
    }
    return units.length > 0 ? units : undefined;
}

/** CR 509.1a (issue #3458) — one blocking creature and the attackers it was
 *  declared against, as indexes into `combat.attackers`. A malformed entry is
 *  dropped, not thrown on; an entry naming no attacker is dropped too, since a
 *  blocker blocking nothing is not a blocker. */
function normalizeBlocker(
    raw: unknown
): { blocker: ScenarioCombatantRef; blocking: number[] } | null {
    if (!isRecord(raw)) return null;
    const blocker = pickCombatantRef(raw.blocker);
    if (blocker === undefined) return null;
    if (!Array.isArray(raw.blocking)) return null;
    const blocking = raw.blocking
        .map((entry) => pickNumber(entry))
        .filter((entry): entry is number => entry !== undefined);
    return blocking.length > 0 ? { blocker, blocking } : null;
}

/** CR 508.1b — the attack targets of a declared combat, tolerantly read: an
 *  entry with no slot, no name or a malformed `nth` is dropped. `undefined`
 *  when nothing survives. */
function normalizeAttackTargets(
    raw: unknown
): ScenarioAttackTarget[] | undefined {
    if (!Array.isArray(raw)) return undefined;
    const targets: ScenarioAttackTarget[] = [];
    for (const entry of raw) {
        if (!isRecord(entry)) continue;
        const attacker = pickNumber(entry.attacker);
        const target = pickString(entry.target);
        if (attacker === undefined || target === undefined) continue;
        const nth = pickNumber(entry.nth);
        if (nth !== undefined && (!Number.isInteger(nth) || nth < 0)) continue;
        targets.push({ attacker, target, ...(nth ? { nth } : {}) });
    }
    return targets.length > 0 ? targets : undefined;
}

/** A list of non-negative integer indexes (attacker slots); a malformed
 *  entry is dropped, an empty result is an absence. */
function pickIndexList(raw: unknown): number[] | undefined {
    if (!Array.isArray(raw)) return undefined;
    const out = raw.filter(
        (entry): entry is number =>
            typeof entry === "number" && Number.isInteger(entry) && entry >= 0
    );
    return out.length > 0 ? out : undefined;
}

/** CR 508.1g / 702.154a — the chosen enlist costs, read tolerantly. */
function normalizeEnlists(raw: unknown): ScenarioEnlist[] | undefined {
    if (!Array.isArray(raw)) return undefined;
    const out: ScenarioEnlist[] = [];
    for (const entry of raw) {
        if (!isRecord(entry)) continue;
        const attacker = pickIndexList([entry.attacker])?.[0];
        const enlisted = pickCombatantRef(entry.enlisted);
        if (attacker === undefined || enlisted === undefined) continue;
        out.push({ attacker, enlisted });
    }
    return out.length > 0 ? out : undefined;
}

/** CR 508.1g / 508.1h — a parked attack cost, read tolerantly. A leg whose
 *  list is malformed is dropped; an empty list is kept, because the leg's
 *  PRESENCE is what says the declaration is parked on it. */
function normalizeAttackTax(raw: unknown): ScenarioAttackTax | undefined {
    if (!isRecord(raw)) return undefined;
    const out: ScenarioAttackTax = {};
    const refs = (value: unknown): ScenarioCombatantRef[] | undefined =>
        Array.isArray(value)
            ? value
                  .map((entry) => pickCombatantRef(entry))
                  .filter((ref): ref is ScenarioCombatantRef => !!ref)
            : undefined;
    if (isRecord(raw.mana)) {
        const tapped = refs(raw.mana.tapped);
        if (tapped) out.mana = { tapped };
    }
    if (isRecord(raw.sacrifice)) {
        const picked = refs(raw.sacrifice.picked);
        if (picked) out.sacrifice = { picked };
    }
    return out.mana || out.sacrifice ? out : undefined;
}

/** CR 702.22c — the attacking bands, read tolerantly. */
function normalizeBands(raw: unknown): number[][] | undefined {
    if (!Array.isArray(raw)) return undefined;
    const out = raw
        .map((band) => pickIndexList(band))
        .filter((band): band is number[] => !!band);
    return out.length > 0 ? out : undefined;
}

/** CR 510.1 — a combatant by its place, read tolerantly. */
function normalizeCombatSide(raw: unknown): ScenarioCombatSide | undefined {
    if (!isRecord(raw)) return undefined;
    const attacker = pickIndexList([raw.attacker])?.[0];
    if (attacker !== undefined) return { attacker };
    const blocker = pickIndexList([raw.blocker])?.[0];
    if (blocker !== undefined) return { blocker };
    return undefined;
}

/** CR 510.1a-c — a damage recipient, read tolerantly. */
function normalizeDamageRecipient(
    raw: unknown
): ScenarioDamageRecipient | undefined {
    const side = normalizeCombatSide(raw);
    if (side) return side;
    if (!isRecord(raw)) return undefined;
    const player = pickSeat(raw.player);
    if (player) return { player };
    const permanent = pickString(raw.permanent);
    if (permanent === undefined) return undefined;
    const nth = pickIndexList([raw.nth])?.[0];
    return { permanent, ...(nth ? { nth } : {}) };
}

/** CR 510.1 — an open combat damage assignment, read tolerantly. A malformed
 *  source or split entry is dropped. */
function normalizeOpenDamage(raw: unknown): ScenarioOpenDamage | undefined {
    if (!isRecord(raw) || !Array.isArray(raw.assignments)) return undefined;
    const assignments: ScenarioDamageAssignment[] = [];
    for (const entry of raw.assignments) {
        if (!isRecord(entry)) continue;
        const source = normalizeCombatSide(entry.source);
        if (!source) continue;
        const assigner = pickSeat(entry.assigner);
        const split = Array.isArray(entry.split)
            ? entry.split.flatMap((part) => {
                  if (!isRecord(part)) return [];
                  const to = normalizeDamageRecipient(part.to);
                  const amount = pickNumber(part.amount);
                  return to && amount !== undefined ? [{ to, amount }] : [];
              })
            : undefined;
        assignments.push({
            source,
            ...(assigner ? { assigner } : {}),
            ...(split ? { split } : {}),
        });
    }
    const confirmedBy = Array.isArray(raw.confirmedBy)
        ? raw.confirmedBy
              .map((seat) => pickSeat(seat))
              .filter((seat): seat is "me" | "opp" => !!seat)
        : [];
    return {
        assignments,
        ...(confirmedBy.length > 0 ? { confirmedBy } : {}),
    };
}

/** CR 400.1 — the card a departed combatant was, read off a raw stored row.
 *  A stack reference is no card in a zone, and is dropped like any other
 *  malformed value. */
function normalizeDepartedNow(raw: unknown): { now?: ScenarioZoneObjectRef } {
    const now = normalizeObjectRef(raw);
    return now !== undefined && now.zone !== "stack" ? { now } : {};
}

/** CR 506.4 (issue #10120) — the departed slots of a declared combat, read
 *  tolerantly (ADR 0044). A malformed entry is dropped; `undefined` when
 *  nothing survives, so an empty `departed` never reaches the spec. */
function normalizeDepartedCombatants(
    raw: unknown
): NonNullable<ScenarioSpec["combat"]>["departed"] {
    if (!isRecord(raw)) return undefined;
    const attackers: ScenarioDepartedAttacker[] = [];
    for (const entry of Array.isArray(raw.attackers) ? raw.attackers : []) {
        if (!isRecord(entry)) continue;
        const slot = pickNumber(entry.slot);
        if (slot === undefined) continue;
        attackers.push({ slot, ...normalizeDepartedNow(entry.now) });
    }
    const blockers: ScenarioDepartedBlocker[] = [];
    for (const entry of Array.isArray(raw.blockers) ? raw.blockers : []) {
        if (!isRecord(entry) || !Array.isArray(entry.blocking)) continue;
        const blocking = entry.blocking
            .map((index) => pickNumber(index))
            .filter((index): index is number => index !== undefined);
        if (blocking.length === 0) continue;
        blockers.push({ blocking, ...normalizeDepartedNow(entry.now) });
    }
    if (attackers.length === 0 && blockers.length === 0) return undefined;
    return {
        ...(attackers.length > 0 ? { attackers } : {}),
        ...(blockers.length > 0 ? { blockers } : {}),
    };
}

/** CR 208.2 / 611.1 / 611.2a (issue #3459) — the tolerant read of one entry's
 *  animate CALL (ADR 0044: a malformed row loads, it never throws).
 *
 *  `power` and `toughness` are the only required halves — an animation with no
 *  P/T is not an animation (CR 208.2), so a row missing either is dropped whole
 *  rather than rebuilt at the printed values, which is precisely the silent
 *  wrong board this field exists to prevent.
 *
 *  The two vocabulary fields are filtered against the engine's own lists rather
 *  than cast: `additionalTypes` against {@link PERMANENT_TYPES} (CR 300.1 — a
 *  battlefield permanent can only gain a permanent type) and `colors` against
 *  the `Color` union. An unrecognised member is DROPPED, never kept: the
 *  rebuild hands both straight to the animate primitive, and a string the engine
 *  does not know would land in a type line or a colour override nothing can read
 *  back. An EMPTY surviving `colors` list is omitted entirely rather than passed
 *  as `[]` — the animate primitive's validator rejects `[]` (no animate clause
 *  reads "becomes colourless"), so an omission is the honest "no colour clause".
 *
 *  `grantedAbilities` is the one vocabulary field NOT filtered, deliberately:
 *  the Mechanics Registry (`cards/mechanicsRegistry.ts`) is the keyword-name
 *  authority and is CI-enforced, so an unknown keyword is not a shape the engine
 *  produces — and unlike a bogus card type or colour, a bogus keyword is INERT
 *  (it becomes a layer-6 entry no consult site matches, it does not corrupt a
 *  type line or a colour override). Filtering it here would pull the whole
 *  registry into every client bundle that imports this module's load path
 *  (`normalizeScenarioSpec`, imported as a VALUE by the debug routes) to catch a
 *  failure that cannot arise from a captured position and does nothing when
 *  hand-authored.
 *
 *  `duration` ABSENT is meaningful (CR 611.2a — INDEFINITE), so a malformed
 *  duration is not silently downgraded to "until end of turn": `phase` is the
 *  one required member, and a row without a readable one carries no duration,
 *  which the round trip then reports as the indefinite animation it rebuilt. */
function normalizeAnimation(raw: unknown): AnimateSpecWithPT | null {
    if (!isRecord(raw)) return null;
    const power = pickNumber(raw.power);
    const toughness = pickNumber(raw.toughness);
    if (power === undefined || toughness === undefined) return null;
    const spec: AnimateSpecWithPT = { power, toughness };
    set(spec, "subtype", pickString(raw.subtype));

    const types = (pickStringArray(raw.additionalTypes) ?? []).filter(
        (type): type is CardType =>
            (PERMANENT_TYPES as readonly string[]).includes(type)
    );
    if (types.length > 0) spec.additionalTypes = types;

    const granted = pickStringArray(raw.grantedAbilities);
    if (granted) spec.grantedAbilities = granted;

    const animColors = (pickStringArray(raw.colors) ?? []).filter(
        (color): color is Color =>
            (ALL_COLORS as readonly string[]).includes(color)
    );
    if (animColors.length > 0) spec.colors = animColors;

    if (isRecord(raw.duration)) {
        const phase = pickString(raw.duration.phase);
        if (phase !== undefined && ANIMATION_PHASES.includes(phase)) {
            const duration: NonNullable<AnimateSpec["duration"]> = {
                phase: phase as NonNullable<AnimateSpec["duration"]>["phase"],
            };
            set(duration, "skip", pickNumber(raw.duration.skip));
            const player = pickString(raw.duration.player);
            if (player === "controller" || player === "opponent") {
                duration.player = player;
            }
            spec.duration = duration;
        }
    }
    return spec;
}

/** CR 611.2 — the phase boundaries a `DurationSpec` may name, as the load path
 *  sees them: the same four the validator's union lists, kept beside the reader
 *  that filters on them. */
const ANIMATION_PHASES: readonly string[] = [
    "end-of-turn",
    "end-of-combat",
    "upkeep",
    "untap",
];

/** CR 601.3b — the tolerant read of one cast-timing flash grant: no valid
 *  seat is no grant; unknown card types are filtered, and a filter that
 *  filters to nothing is DROPPED with the entry rather than widened to "every
 *  spell" (an empty filter would be a different grant). */
function normalizeCastTimingFlashGrant(
    raw: unknown
): ScenarioCastTimingFlashGrant | undefined {
    if (!isRecord(raw)) return undefined;
    if (raw.player !== "me" && raw.player !== "opp") return undefined;
    const grant: ScenarioCastTimingFlashGrant = { player: raw.player };
    if (raw.cardTypes !== undefined) {
        const types = (pickStringArray(raw.cardTypes) ?? []).filter(
            (type): type is CardType =>
                (CARD_TYPES as readonly string[]).includes(type)
        );
        if (types.length === 0) return undefined;
        grant.cardTypes = types;
    }
    return grant;
}

/** CR 601.3 — the tolerant read of one cast lock: no valid seat is no lock;
 *  unknown card types are filtered, and a filter that filters to nothing is
 *  DROPPED with the entry rather than widened to "every spell". */
function normalizeCastLock(raw: unknown): ScenarioCastLock | undefined {
    if (!isRecord(raw)) return undefined;
    if (raw.player !== "me" && raw.player !== "opp") return undefined;
    const lock: ScenarioCastLock = { player: raw.player };
    for (const key of ["cardTypes", "excludeCardTypes"] as const) {
        if (raw[key] === undefined) continue;
        const types = (pickStringArray(raw[key]) ?? []).filter(
            (type): type is CardType =>
                (CARD_TYPES as readonly string[]).includes(type)
        );
        if (types.length === 0) return undefined;
        lock[key] = types;
    }
    return lock;
}

/** CR 611.2a — the tolerant read of one player restriction: no valid seat or
 *  kind is no restriction; a duration other than "turn" reads as the rest of
 *  the game, the engine's own default. */
function normalizePlayerRestriction(
    raw: unknown
): ScenarioPlayerRestriction | undefined {
    if (!isRecord(raw)) return undefined;
    if (raw.player !== "me" && raw.player !== "opp") return undefined;
    if (
        raw.kind !== "cantGainLife" &&
        raw.kind !== "cantCastSpells" &&
        raw.kind !== "cantCastOutsideHand"
    ) {
        return undefined;
    }
    const entry: ScenarioPlayerRestriction = {
        player: raw.player,
        kind: raw.kind,
    };
    if (raw.duration === "turn") entry.duration = "turn";
    if (raw.untilNextTurnOf === "me" || raw.untilNextTurnOf === "opp") {
        entry.untilNextTurnOf = raw.untilNextTurnOf;
    }
    return entry;
}

/** CR 402.2 — a maximum hand size: a non-negative count or "unlimited". */
function pickHandSize(value: unknown): number | "unlimited" | undefined {
    if (value === "unlimited") return value;
    const count = pickNumber(value);
    return count !== undefined && count >= 0 ? count : undefined;
}

/** CR 707.9b — the tolerant read of a `copyExcept` stamp: every member kept
 *  only when well-typed, union members filtered against the engine's own
 *  lists, and a stamp with nothing left is an absence (ADR 0044). */
function normalizeCopyExcept(raw: unknown): CopyExcept | undefined {
    if (!isRecord(raw)) return undefined;
    const except: CopyExcept = {};
    set(except, "name", pickString(raw.name));
    set(except, "basePower", pickNumber(raw.basePower));
    set(except, "baseToughness", pickNumber(raw.baseToughness));
    const colorOverride = (pickStringArray(raw.colorOverride) ?? []).filter(
        (color): color is Color =>
            (ALL_COLORS as readonly string[]).includes(color)
    );
    if (colorOverride.length > 0) except.colorOverride = colorOverride;
    const types = (pickStringArray(raw.additionalTypes) ?? []).filter(
        (type): type is CardType =>
            (CARD_TYPES as readonly string[]).includes(type)
    );
    if (types.length > 0) except.additionalTypes = types;
    set(except, "additionalSubtypes", pickStringArray(raw.additionalSubtypes));
    const supertypes = (pickStringArray(raw.additionalSupertypes) ?? []).filter(
        (type): type is CardSupertype =>
            (CARD_SUPERTYPES as readonly string[]).includes(type)
    );
    if (supertypes.length > 0) except.additionalSupertypes = supertypes;
    set(
        except,
        "additionalStaticAbilities",
        pickStringArray(raw.additionalStaticAbilities)
    );
    if (Array.isArray(raw.additionalActivatedAbilities)) {
        const gained = raw.additionalActivatedAbilities.flatMap((entry) => {
            if (!isRecord(entry)) return [];
            const sourceCardId = pickString(entry.sourceCardId);
            const abilityId = pickString(entry.abilityId);
            return sourceCardId === undefined || abilityId === undefined
                ? []
                : [{ sourceCardId, abilityId }];
        });
        if (gained.length > 0) except.additionalActivatedAbilities = gained;
    }
    if (pickBoolean(raw.noManaCost) === true) except.noManaCost = true;
    return Object.keys(except).length > 0 ? except : undefined;
}

const ZONES = ["hand", "battlefield", "library", "graveyard", "exile"] as const;

/** Issue #12465 — the stored history block: each flag kept only as `true`,
 *  each list of ability ids and each tally kept for its well-formed entries,
 *  each reference list for its zone references (a stack reference or a
 *  malformed one is dropped, never guessed at). A block with nothing left is
 *  an absence. */
function normalizeCardHistory(raw: unknown): ScenarioCardHistory | undefined {
    if (!isRecord(raw)) return undefined;
    const out: ScenarioCardHistory = {};
    if (raw.dealtDamageToOpponentThisTurn === true) {
        out.dealtDamageToOpponentThisTurn = true;
    }
    if (raw.dealtDeathtouchDamage === true) out.dealtDeathtouchDamage = true;
    set(out, "exhaustedAbilities", pickStringArray(raw.exhaustedAbilities));
    set(out, "actionsTakenThisTurn", pickStringArray(raw.actionsTakenThisTurn));
    set(
        out,
        "manaAddedByAbilitiesThisTurn",
        pickStringArray(raw.manaAddedByAbilitiesThisTurn)
    );
    if (isRecord(raw.triggersThisTurn)) {
        const tally: Record<string, number> = {};
        for (const [abilityId, count] of Object.entries(raw.triggersThisTurn)) {
            const n = pickNumber(count);
            if (n !== undefined && n > 0) tally[abilityId] = n;
        }
        if (Object.keys(tally).length > 0) out.triggersThisTurn = tally;
    }
    for (let i = 0; i < SCENARIO_CARD_HISTORY_REF_KEYS.length; i++) {
        const key = SCENARIO_CARD_HISTORY_REF_KEYS[i];
        const list = raw[key];
        if (!Array.isArray(list)) continue;
        const refs = list.flatMap((entry) => {
            const ref = normalizeObjectRef(entry);
            return ref && ref.zone !== "stack" ? [ref] : [];
        });
        if (refs.length > 0) out[key] = refs;
    }
    return Object.keys(out).length > 0 ? out : undefined;
}

/** Issue #12466 — the stored zone-change block: each flag kept only as
 *  `true`, the keyword list for its strings, the exile link for a zone
 *  reference (a stack reference or a malformed one is dropped, never guessed
 *  at). A block with nothing left is an absence. */
function normalizeZoneChange(raw: unknown): ScenarioZoneChange | undefined {
    if (!isRecord(raw)) return undefined;
    const out: ScenarioZoneChange = {};
    const exiledBy = normalizeZoneRef(raw.exiledBy);
    if (exiledBy) out.exiledBy = exiledBy;
    const createdBy = normalizeZoneRef(raw.createdBy);
    if (createdBy) out.createdBy = createdBy;
    const linkedToken = normalizeZoneRef(raw.linkedToken);
    if (linkedToken) out.linkedToken = linkedToken;
    set(out, "keywordsAtLeave", pickStringArray(raw.keywordsAtLeave));
    if (raw.exileOnDeath === true) out.exileOnDeath = true;
    if (raw.exileOnLeave === true) out.exileOnLeave = true;
    return Object.keys(out).length > 0 ? out : undefined;
}

/** CR 614.12a / 608.2h — the stored choices block: each verbatim field kept
 *  only when it reads as its own shape (a name list for its strings), each
 *  captured row only whole. A block with nothing left is an absence. */
function normalizeCardChoices(raw: unknown): ScenarioCardChoices | undefined {
    if (!isRecord(raw)) return undefined;
    const out: ScenarioCardChoices = {};
    set(out, "chosenName", pickString(raw.chosenName));
    set(out, "chosenSubtypes", pickStringArray(raw.chosenSubtypes));
    set(out, "chosenModeId", pickString(raw.chosenModeId));
    set(out, "pileLabel", pickString(raw.pileLabel));
    set(out, "chosenPlayer", pickSeat(raw.chosenPlayer));
    if (Array.isArray(raw.capturedBindings)) {
        const bindings = raw.capturedBindings.flatMap((entry) => {
            const binding = normalizeCapturedBinding(entry);
            return binding ? [binding] : [];
        });
        if (bindings.length > 0) out.capturedBindings = bindings;
    }
    return Object.keys(out).length > 0 ? out : undefined;
}

/** A stored flag: `true`, absent (`false` says nothing), or `null` when it is
 *  there and reads as neither. */
function readStoredFlag(value: unknown): true | undefined | null {
    if (value === true) return true;
    return value === undefined || value === false ? undefined : null;
}

/** One stored key of the permission block as its own shape
 *  (`SCENARIO_CAST_PERMISSION_VALUE_KEYS`), `null` when it is there and does
 *  not read. */
function readStoredPermissionKey(key: string, value: unknown): unknown {
    if (value === undefined) return undefined;
    switch (
        (SCENARIO_CAST_PERMISSION_VALUE_KEYS as Record<string, string>)[key]
    ) {
        case "number":
            return pickNumber(value) ?? null;
        case "flag":
            return readStoredFlag(value);
        case "breadth":
            return value === "any-color" || value === "any-type" ? value : null;
        case "record":
            return isRecord(value) ? value : null;
        default:
            return pickSeat(value) ?? null;
    }
}

/** CR 601.3 — the stored permission block, read one permission at a time: a
 *  permission with a key that does not read goes WHOLE, since what that key
 *  narrowed (a window, a condition, a cost, the grantee) would otherwise load
 *  as a wider permission than the spec states. A block with nothing left is
 *  an absence. */
function normalizeCastPermission(
    raw: unknown
): ScenarioCastPermission | undefined {
    if (!isRecord(raw)) return undefined;
    const out: Record<string, unknown> = {};
    SCENARIO_CAST_PERMISSION_GROUPS.forEach((group) => {
        const read = group.map((key) => readStoredPermissionKey(key, raw[key]));
        if (read.includes(null)) return;
        group.forEach((key, i) => set(out, key, read[i]));
    });
    return Object.keys(out).length > 0
        ? (out as ScenarioCastPermission)
        : undefined;
}

/** Issue #12471 — the stored overlays block: each field kept only when it
 *  reads as its own shape (a designation only as `true`, a level only as a
 *  positive whole number). A block with nothing left is an absence. */
function normalizeCardOverlays(raw: unknown): ScenarioCardOverlays | undefined {
    if (!isRecord(raw)) return undefined;
    const out: ScenarioCardOverlays = {};
    set(out, "subtypeAdds", pickStringArray(raw.subtypeAdds));
    if (raw.monstrous === true) out.monstrous = true;
    if (raw.ringBearer === true) out.ringBearer = true;
    if (raw.saddled === true) out.saddled = true;
    if (raw.solved === true) out.solved = true;
    // CR 701.19a / 701.19c / 615.12 (issue #12476) — the card's shields.
    const shields = pickNumber(raw.regenerationShields);
    if (shields !== undefined && Number.isInteger(shields) && shields > 0) {
        out.regenerationShields = shields;
    }
    if (raw.cantBeRegeneratedThisTurn === true) {
        out.cantBeRegeneratedThisTurn = true;
    }
    if (raw.damageLockThisTurn === true) out.damageLockThisTurn = true;
    const level = pickNumber(raw.classLevel);
    if (level !== undefined && Number.isInteger(level) && level > 0) {
        out.classLevel = level;
    }
    set(
        out,
        "supertypeChanges",
        normalizeLedgerRows(raw.supertypeChanges, normalizeSupertypeChange)
    );
    set(
        out,
        "typeLineSets",
        normalizeLedgerRows(raw.typeLineSets, normalizeTypeLineSet)
    );
    set(
        out,
        "textChanges",
        normalizeLedgerRows(raw.textChanges, normalizeTextChange)
    );
    set(out, "colorSets", normalizeColorSets(raw.colorSets));
    set(out, "subtypeSets", normalizeSubtypeSets(raw.subtypeSets));
    set(out, "control", normalizeControlLedger(raw.control));
    set(
        out,
        "sourceTappedPT",
        normalizeLedgerRows(raw.sourceTappedPT, normalizeSourceTappedPT)
    );
    set(
        out,
        "enchantRestriction",
        normalizeEnchantRestriction(raw.enchantRestriction)
    );
    set(
        out,
        "abilityLosses",
        normalizeLedgerRows(raw.abilityLosses, normalizeAbilityLoss)
    );
    set(
        out,
        "abilityGrants",
        normalizeLedgerRows(raw.abilityGrants, normalizeAbilityGrant)
    );
    return Object.keys(out).length > 0 ? out : undefined;
}

/** CR 611.2a — one stored no-duration ability grant. */
function normalizeAbilityGrant(raw: unknown): ScenarioAbilityGrant | undefined {
    if (!isRecord(raw)) return undefined;
    if (raw.kind !== "activated" && raw.kind !== "triggered") return undefined;
    if (typeof raw.card !== "string" || typeof raw.abilityId !== "string") {
        return undefined;
    }
    const out: ScenarioAbilityGrant = {
        kind: raw.kind,
        card: raw.card,
        abilityId: raw.abilityId,
    };
    if (raw.kind === "activated" && raw.origin === "card-abilities") {
        out.origin = "card-abilities";
    }
    return out;
}

/** CR 113.1b — one stored player-granted ability. */
function normalizeGrantedAbility(
    raw: unknown
): ScenarioGrantedAbility | undefined {
    if (!isRecord(raw)) return undefined;
    const player = pickSeat(raw.player);
    const duration = normalizeContinuousEffectDuration(raw.duration);
    if (
        !player ||
        typeof raw.card !== "string" ||
        typeof raw.abilityId !== "string" ||
        !duration
    ) {
        return undefined;
    }
    const out: ScenarioGrantedAbility = {
        player,
        card: raw.card,
        abilityId: raw.abilityId,
        duration,
    };
    const turn = pickNumber(raw.grantedAtTurn);
    if (turn !== undefined && Number.isInteger(turn)) {
        out.grantedAtTurn = turn;
    }
    return out;
}

/** CR 613.1b / 108.3 — the control ledger, kept WHOLE like every ledger: a
 *  non-empty list of rows, each naming its controller and its source. */
function normalizeControlLedger(
    raw: unknown
): ScenarioControlLedger | undefined {
    if (!isRecord(raw)) return undefined;
    const owner = pickSeat(raw.owner);
    const base = pickSeat(raw.base);
    const changes = normalizeLedgerRows(raw.changes, normalizeControlChange);
    if (!owner || !base || !changes) return undefined;
    return { owner, base, changes };
}

/** One control row, dropped when its controller, source, condition or
 *  duration is unreadable. */
function normalizeControlChange(
    raw: unknown
): ScenarioControlChange | undefined {
    if (!isRecord(raw)) return undefined;
    const controller = pickSeat(raw.controller);
    const previous = pickSeat(raw.previous);
    const source = normalizeZoneRef(raw.source);
    if (!controller || !previous || !source) return undefined;
    const out: ScenarioControlChange = { controller, previous, source };
    if (raw.condition !== undefined) {
        const condition = raw.condition;
        if (!isRecord(condition)) return undefined;
        if (condition.kind === "controller-controls-source") {
            const seat = pickSeat(condition.controller);
            if (!seat) return undefined;
            out.condition = { kind: condition.kind, controller: seat };
        } else if (
            condition.kind === "source-tapped-and-power-ge" ||
            condition.kind === "source-tapped"
        ) {
            out.condition = { kind: condition.kind };
        } else {
            return undefined;
        }
    }
    if (raw.duration !== undefined) {
        const duration = normalizeContinuousEffectDuration(raw.duration);
        if (!duration) return undefined;
        out.duration = duration;
    }
    if (raw.tapOnLoss === true) out.tapOnLoss = true;
    return out;
}

/** CR 613.1f — one ability loss. A `source` that does not read drops the row:
 *  without it the loss would never end. */
function normalizeAbilityLoss(raw: unknown): ScenarioAbilityLoss | undefined {
    if (!isRecord(raw)) return undefined;
    if (raw.source === undefined) return {};
    const source = normalizeZoneRef(raw.source);
    return source ? { source } : undefined;
}

/** CR 611.2b — one source-tapped P/T row: two integers and a source. */
function normalizeSourceTappedPT(
    raw: unknown
): ScenarioSourceTappedPT | undefined {
    if (!isRecord(raw)) return undefined;
    const power = pickNumber(raw.power);
    const toughness = pickNumber(raw.toughness);
    const source = normalizeZoneRef(raw.source);
    if (
        power === undefined ||
        toughness === undefined ||
        !Number.isInteger(power) ||
        !Number.isInteger(toughness) ||
        !source
    ) {
        return undefined;
    }
    return { power, toughness, source };
}

/** CR 303.4 / 702.5a — a granted enchant clause: known card types, a player
 *  flag, a host reference and a type-or-subtype union, any of them, at least
 *  one. */
function normalizeEnchantRestriction(
    raw: unknown
): ScenarioEnchantRestriction | undefined {
    if (!isRecord(raw)) return undefined;
    const out: ScenarioEnchantRestriction = {};
    if (raw.types !== undefined) {
        const types = pickExactCardTypes(raw.types);
        if (!types) return undefined;
        out.types = types;
    }
    if (raw.players === true) out.players = true;
    if (raw.host !== undefined) {
        const host = normalizeZoneRef(raw.host);
        if (!host) return undefined;
        out.host = host;
    }
    if (raw.typeOrSubtype !== undefined) {
        const filter = raw.typeOrSubtype;
        if (!isRecord(filter)) return undefined;
        const types = pickExactCardTypes(filter.types);
        const subtypes = pickExactStrings(filter.subtypes);
        if (!types || !subtypes) return undefined;
        out.typeOrSubtype = { types, subtypes };
        if (filter.supertypes !== undefined) {
            const supertypes = Array.isArray(filter.supertypes)
                ? filter.supertypes
                : undefined;
            if (
                !supertypes ||
                !supertypes.every((s) =>
                    (CARD_SUPERTYPES as readonly unknown[]).includes(s)
                )
            ) {
                return undefined;
            }
            out.typeOrSubtype.supertypes = (
                supertypes as CardSupertype[]
            ).slice();
        }
    }
    return Object.keys(out).length > 0 ? out : undefined;
}

/** The stored `ScenarioCard.combatRules` block: a marker kept only as `true`,
 *  a must-block reference kept on its own, the grants and the evasion filters
 *  kept WHOLE or not at all (a filter missing from a cumulative list would
 *  widen what blocks). A block with nothing left is an absence. */
function normalizeCardCombatRules(
    raw: unknown
): ScenarioCardCombatRules | undefined {
    if (!isRecord(raw)) return undefined;
    const out: ScenarioCardCombatRules = {};
    for (let i = 0; i < SCENARIO_CARD_COMBAT_FLAGS.length; i++) {
        const key = SCENARIO_CARD_COMBAT_FLAGS[i];
        if (raw[key] === true) out[key] = true;
    }
    const extra = pickNumber(raw.canBlockAdditional);
    if (extra !== undefined && Number.isInteger(extra) && extra > 0) {
        out.canBlockAdditional = extra;
    }
    const keys = [
        "mustBlockAttackersThisTurn",
        "mustBlockAttackersThisCombat",
    ] as const;
    for (let i = 0; i < keys.length; i++) {
        const list = raw[keys[i]];
        if (!Array.isArray(list)) continue;
        const refs = list.flatMap((entry) => normalizeZoneRef(entry) ?? []);
        if (refs.length > 0) out[keys[i]] = refs;
    }
    set(
        out,
        "cantBeBlockedBySubtypesThisTurn",
        pickStringArray(raw.cantBeBlockedBySubtypesThisTurn)
    );
    set(
        out,
        "cantBeBlockedExceptByThisTurn",
        normalizeLedgerRows(raw.cantBeBlockedExceptByThisTurn, (entry) =>
            isRecord(entry) ? (entry as PermanentFilter) : undefined
        )
    );
    set(
        out,
        "grantedAttackRequirements",
        normalizeLedgerRows(raw.grantedAttackRequirements, (entry) => {
            if (!isRecord(entry)) return undefined;
            const duration = normalizeContinuousEffectDuration(entry.duration);
            const defender = pickSeat(entry.defender);
            // An unreadable boundary or player is not "indefinite" or
            // "attacks anyone": the row is unreadable.
            if (entry.duration !== undefined && !duration) return undefined;
            if (entry.defender !== undefined && !defender) return undefined;
            return {
                ...(duration ? { duration } : {}),
                ...(defender ? { defender } : {}),
            };
        })
    );
    return Object.keys(out).length > 0 ? out : undefined;
}

/** The stored `spec.combatRules` block: a marker kept only as `true`, a player
 *  only as a seat, a pile restriction only whole. A block with nothing left is
 *  an absence. */
function normalizeCombatRules(raw: unknown): ScenarioCombatRules | undefined {
    if (!isRecord(raw)) return undefined;
    const out: ScenarioCombatRules = {};
    for (let i = 0; i < SCENARIO_COMBAT_FLAGS.length; i++) {
        const key = SCENARIO_COMBAT_FLAGS[i];
        if (raw[key] === true) out[key] = true;
    }
    set(out, "allCreaturesMustAttack", pickSeat(raw.allCreaturesMustAttack));
    set(
        out,
        "playerAttackRequirements",
        pickSeat(raw.playerAttackRequirements)
    );
    if (Array.isArray(raw.combatBlockRestrictions)) {
        const rows = raw.combatBlockRestrictions.flatMap((entry) => {
            if (!isRecord(entry)) return [];
            const attacker = normalizeZoneRef(entry.attacker);
            const allowedPileLabel = pickString(entry.allowedPileLabel);
            return attacker && allowedPileLabel !== undefined
                ? [{ attacker, allowedPileLabel }]
                : [];
        });
        if (rows.length > 0) out.combatBlockRestrictions = rows;
    }
    return Object.keys(out).length > 0 ? out : undefined;
}

/** CR 502.3 / 611.2b — the stored `ScenarioCard.turnStructure` block: the
 *  flag kept only as `true`, the lock list kept WHOLE or not at all (a source
 *  missing from it would free the permanent to untap). A block with nothing
 *  left is an absence. */
function normalizeCardTurnStructure(
    raw: unknown
): ScenarioCardTurnStructure | undefined {
    if (!isRecord(raw)) return undefined;
    const out: ScenarioCardTurnStructure = {};
    if (raw.skipNextUntap === true) out.skipNextUntap = true;
    set(
        out,
        "untapLockedBy",
        normalizeLedgerRows(raw.untapLockedBy, normalizeZoneRef)
    );
    return Object.keys(out).length > 0 ? out : undefined;
}

/** CR 500.7 / 500.8 / 504.1 / 614.10 — the stored `spec.turnStructure` block.
 *  Every list is a queue or a tally whose loss changes what comes next, so
 *  each is kept WHOLE or not at all, a count only as a positive integer. A
 *  block with nothing left is an absence. */
function normalizeTurnStructure(
    raw: unknown
): ScenarioTurnStructure | undefined {
    if (!isRecord(raw)) return undefined;
    const out: ScenarioTurnStructure = {};
    set(out, "extraTurns", normalizeLedgerRows(raw.extraTurns, pickSeat));
    set(
        out,
        "scheduledExtraTurns",
        normalizeLedgerRows(raw.scheduledExtraTurns, (entry) => {
            if (!isRecord(entry)) return undefined;
            const player = pickSeat(entry.player);
            const afterNextTurnOf = pickSeat(entry.afterNextTurnOf);
            if (!player || !afterNextTurnOf) return undefined;
            return {
                player,
                afterNextTurnOf,
                ...(entry.armed === true ? { armed: true as const } : {}),
            };
        })
    );
    set(
        out,
        "extraPhases",
        normalizeLedgerRows(raw.extraPhases, (entry) =>
            isRecord(entry) && entry.kind === "combat"
                ? { kind: "combat" as const }
                : undefined
        )
    );
    const combats = pickNumber(raw.extraCombatsThisTurn);
    if (combats !== undefined && Number.isInteger(combats) && combats > 0) {
        out.extraCombatsThisTurn = combats;
    }
    set(
        out,
        "skipDrawStepThisTurn",
        normalizeLedgerRows(raw.skipDrawStepThisTurn, pickSeat)
    );
    if (isRecord(raw.skipNextTurn)) {
        const count = (value: unknown): number | undefined => {
            const n = pickNumber(value);
            return n !== undefined && Number.isInteger(n) && n > 0
                ? n
                : undefined;
        };
        const skips: NonNullable<ScenarioTurnStructure["skipNextTurn"]> = {};
        set(skips, "me", count(raw.skipNextTurn.me));
        set(skips, "opp", count(raw.skipNextTurn.opp));
        if (Object.keys(skips).length > 0) out.skipNextTurn = skips;
    }
    return Object.keys(out).length > 0 ? out : undefined;
}

function pickColor(value: unknown): Color | undefined {
    return typeof value === "string" && SPENDABLE_COLORS.has(value)
        ? (value as Color)
        : undefined;
}

/** The entries of a stored list that read, each kept or dropped WHOLE: a row
 *  missing its filter, player or card would apply to more than it states. */
function pickRows<T>(
    raw: unknown,
    pickRow: (row: Record<string, unknown>) => T | undefined
): T[] | undefined {
    if (!Array.isArray(raw)) return undefined;
    const rows = raw.flatMap((entry) => {
        const row = isRecord(entry) ? pickRow(entry) : undefined;
        return row === undefined ? [] : [row];
    });
    return rows.length > 0 ? rows : undefined;
}

/** A stored `{ me?, opp? }` pair, each seat read by `pick`. */
function pickSeatPair<T>(
    raw: unknown,
    pick: (value: unknown) => T | undefined
): { me?: T; opp?: T } | undefined {
    if (!isRecord(raw)) return undefined;
    const pair: { me?: T; opp?: T } = {};
    set(pair, "me", pick(raw.me));
    set(pair, "opp", pick(raw.opp));
    return Object.keys(pair).length > 0 ? pair : undefined;
}

const pickBreadth = (value: unknown): ManaSubstitutionBreadth | undefined =>
    value === "any-color" || value === "any-type" ? value : undefined;

function pickSpellCostReduction(
    row: Record<string, unknown>
): ScenarioSpellCostReduction | undefined {
    const player = pickSeat(row.player);
    if (!player || !isRecord(row.costReduction)) return undefined;
    if (row.filter !== undefined && !isRecord(row.filter)) return undefined;
    return {
        player,
        costReduction: row.costReduction as CostReductionAmount,
        ...(row.filter ? { filter: row.filter as SpellFilter } : {}),
    };
}

/** The stored `spec.manaModifiers` block, read entry by entry. A block with
 *  nothing left is an absence. */
function normalizeManaModifiers(
    raw: unknown
): ScenarioManaModifiers | undefined {
    if (!isRecord(raw)) return undefined;
    const out: ScenarioManaModifiers = {};
    set(
        out,
        "spellCostReductionsThisTurn",
        pickRows(raw.spellCostReductionsThisTurn, pickSpellCostReduction)
    );
    set(
        out,
        "spellCostReductionsUntilNextTurn",
        pickRows(raw.spellCostReductionsUntilNextTurn, (row) => {
            const reduction = pickSpellCostReduction(row);
            const expiresAtTurnOf = pickSeat(row.expiresAtTurnOf);
            return reduction && expiresAtTurnOf
                ? { ...reduction, expiresAtTurnOf }
                : undefined;
        })
    );
    set(
        out,
        "spellManaSubstitutionGrants",
        pickSeatPair(raw.spellManaSubstitutionGrants, (value) => {
            const list = Array.isArray(value)
                ? value.flatMap((entry) => pickBreadth(entry) ?? [])
                : [];
            return list.length > 0 ? list : undefined;
        })
    );
    set(
        out,
        "manaSubstitutionGrantsThisTurn",
        pickSeatPair(raw.manaSubstitutionGrantsThisTurn, (value) =>
            pickRows(value, (row) => {
                const from = pickColor(row.from);
                const breadth = pickBreadth(row.breadth);
                return from && breadth ? { from, breadth } : undefined;
            })
        )
    );
    set(
        out,
        "manaProductionColorThisTurn",
        pickSeatPair(raw.manaProductionColorThisTurn, pickColor)
    );
    set(
        out,
        "landManaRidersThisTurn",
        pickRows(raw.landManaRidersThisTurn, (row) => {
            const color = pickColor(row.color);
            const { mode } = row;
            const subtype = pickString(row.subtype);
            const player = pickSeat(row.player);
            const controller = pickSeat(row.controller);
            if (
                !color ||
                (mode !== "additional" && mode !== "override") ||
                (row.subtype !== undefined && subtype === undefined) ||
                (row.player !== undefined && !player) ||
                (row.controller !== undefined && !controller)
            ) {
                return undefined;
            }
            return {
                ...(subtype !== undefined ? { subtype } : {}),
                ...(player ? { player } : {}),
                color,
                mode,
                ...(controller ? { controller } : {}),
            };
        })
    );
    return Object.keys(out).length > 0 ? out : undefined;
}

/** The stored `ScenarioCard.notedMana`, kept whole or not at all: without the
 *  card it names, its mana would be spendable on anything (CR 106.6). */
function normalizeNotedMana(raw: unknown): ScenarioNotedMana | undefined {
    if (!isRecord(raw) || !isRecord(raw.mana)) return undefined;
    const castableCard = normalizeZoneRef(raw.castableCard);
    if (raw.castableCard !== undefined && !castableCard) return undefined;
    return {
        mana: pickManaRecord(raw.mana) ?? {},
        ...(castableCard ? { castableCard } : {}),
    };
}

/** CR 613.7 — the stored `ScenarioCard.timestamps` block. A list is kept whole
 *  or not at all: each rank belongs to the ledger row at its own index. */
function normalizeCardTimestamps(
    raw: unknown
): ScenarioCardTimestamps | undefined {
    if (!isRecord(raw)) return undefined;
    const out: ScenarioCardTimestamps = {};
    set(out, "static", pickNumber(raw.static));
    set(out, "animation", pickNumber(raw.animation));
    set(out, "counters", pickCountRecord(raw.counters));
    for (const key of [
        "subtypeAdds",
        "supertypeChanges",
        "typeLineSets",
        "textChanges",
        "subtypeSets",
        "colorSets",
        "control",
        "abilityLosses",
        "abilityGrants",
    ] as const) {
        const list = raw[key];
        if (!Array.isArray(list)) continue;
        const ranks = list.map((rank) => pickNumber(rank));
        if (ranks.every((rank) => rank !== undefined)) out[key] = ranks;
    }
    return Object.keys(out).length > 0 ? out : undefined;
}

/** Issue #12476 — the stored `damageShields` block: each list kept entry by
 *  entry, an entry with an unreadable reference, seat, amount or duration
 *  dropped WHOLE (a shield missing its scope would protect the wrong thing).
 *  A block with nothing left is an absence. */
function normalizeDamageShields(
    raw: unknown
): ScenarioDamageShields | undefined {
    if (!isRecord(raw)) return undefined;
    const out: ScenarioDamageShields = {};
    const list = <T>(
        value: unknown,
        one: (entry: Record<string, unknown>) => T | undefined
    ): T[] | undefined => {
        if (!Array.isArray(value)) return undefined;
        const kept = value
            .map((entry) => (isRecord(entry) ? one(entry) : undefined))
            .filter((entry): entry is T => entry !== undefined);
        return kept.length > 0 ? kept : undefined;
    };
    const count = (value: unknown): number | undefined => {
        const n = pickNumber(value);
        return n !== undefined && Number.isInteger(n) && n >= 0 ? n : undefined;
    };
    const duration = normalizeContinuousEffectDuration;
    set(
        out,
        "preventionEffects",
        list(raw.preventionEffects, (e) => {
            const source = normalizeZoneRef(e.source);
            const player = pickSeat(e.player);
            const d = duration(e.duration);
            if (!source || !player || !d) return undefined;
            const entry: NonNullable<
                ScenarioDamageShields["preventionEffects"]
            >[number] = { source, player, duration: d };
            if (e.match !== undefined) {
                const match = normalizeShieldSourceMatch(e.match);
                if (!match) return undefined;
                entry.match = match;
            }
            if (e.then !== undefined) {
                const dealer = isRecord(e.then) ? e.then.dealer : undefined;
                if (!isRecord(dealer)) return undefined;
                const controller = pickSeat(dealer.controller);
                const owner = pickSeat(dealer.owner);
                const types = pickExactCardTypes(dealer.types);
                const subtypes = pickExactStrings(dealer.subtypes);
                const statics = pickExactStrings(dealer.staticAbilities);
                if (!controller || !owner || !types || !subtypes || !statics) {
                    return undefined;
                }
                entry.then = {
                    dealer: {
                        controller,
                        owner,
                        types,
                        subtypes,
                        staticAbilities: statics,
                    },
                };
                const cardId = pickString(dealer.cardId);
                if (cardId !== undefined) entry.then.dealer.cardId = cardId;
            }
            return entry;
        })
    );
    set(
        out,
        "targetPreventionShields",
        list(raw.targetPreventionShields, (e) => {
            const target = normalizeShieldRecipient(e.target);
            const remaining = count(e.remaining);
            const d = duration(e.duration);
            if (!target || remaining === undefined || !d) return undefined;
            const entry: NonNullable<
                ScenarioDamageShields["targetPreventionShields"]
            >[number] = { target, remaining, duration: d };
            set(entry, "amount", count(e.amount));
            set(entry, "tallyId", pickString(e.tallyId));
            return entry;
        })
    );
    set(
        out,
        "playerDamagePrevention",
        list(raw.playerDamagePrevention, (e) => {
            const player = pickSeat(e.player);
            const remaining = count(e.remaining);
            const d = duration(e.duration);
            const mode =
                e.mode === "all" || e.mode === "half-down" ? e.mode : undefined;
            if (!player || remaining === undefined || !d || !mode) {
                return undefined;
            }
            const entry: NonNullable<
                ScenarioDamageShields["playerDamagePrevention"]
            >[number] = { player, mode, remaining, duration: d };
            if (e.source !== undefined) {
                const source = normalizeZoneRef(e.source);
                if (!source) return undefined;
                entry.source = source;
            }
            set(
                entry,
                "sourceStaticAbility",
                pickString(e.sourceStaticAbility)
            );
            return entry;
        })
    );
    if (isRecord(raw.preventionTallies)) {
        const tallies: Record<string, number> = {};
        for (const [key, value] of Object.entries(raw.preventionTallies)) {
            const n = count(value);
            if (n !== undefined) tallies[key] = n;
        }
        if (Object.keys(tallies).length > 0) out.preventionTallies = tallies;
    }
    if (raw.preventAllCombatDamageThisTurn === true) {
        out.preventAllCombatDamageThisTurn = true;
    }
    if (raw.damageUnpreventableThisTurn === true) {
        out.damageUnpreventableThisTurn = true;
    }
    set(
        out,
        "sourcePreventionShields",
        list(raw.sourcePreventionShields, (e) => {
            const entry: NonNullable<
                ScenarioDamageShields["sourcePreventionShields"]
            >[number] = {};
            if (e.sources !== undefined) {
                if (!Array.isArray(e.sources)) return undefined;
                const sources = e.sources.map(normalizeZoneRef);
                if (sources.some((ref) => !ref)) return undefined;
                entry.sources = sources as ScenarioZoneObjectRef[];
            }
            if (e.match !== undefined) {
                const match = normalizeShieldSourceMatch(e.match);
                if (!match) return undefined;
                entry.match = match;
            }
            set(entry, "combatOnly", pickBoolean(e.combatOnly));
            set(entry, "recipient", pickSeat(e.recipient));
            set(entry, "assignsNone", pickBoolean(e.assignsNone));
            set(entry, "preventionWatchId", pickString(e.preventionWatchId));
            return entry;
        })
    );
    set(
        out,
        "recipientPreventionShields",
        list(raw.recipientPreventionShields, (e) => {
            if (!isRecord(e.match)) return undefined;
            const match: NonNullable<
                ScenarioDamageShields["recipientPreventionShields"]
            >[number]["match"] = {};
            set(match, "controller", pickSeat(e.match.controller));
            set(match, "cardType", pickCardType(e.match.cardType));
            if (e.match.sourceColors !== undefined) {
                const colors = pickExactColors(e.match.sourceColors);
                if (!colors) return undefined;
                match.sourceColors = colors;
            }
            if (Object.keys(match).length === 0) return undefined;
            const entry: NonNullable<
                ScenarioDamageShields["recipientPreventionShields"]
            >[number] = { match };
            set(entry, "combatOnly", pickBoolean(e.combatOnly));
            return entry;
        })
    );
    set(
        out,
        "damageRedirections",
        list(raw.damageRedirections, normalizeDamageRedirection)
    );
    set(
        out,
        "combatDamageRedirectToPermanent",
        list(raw.combatDamageRedirectToPermanent, (e) => {
            const player = pickSeat(e.player);
            const to = normalizeZoneRef(e.to);
            return player && to ? { player, to } : undefined;
        })
    );
    set(
        out,
        "damageCapShields",
        list(raw.damageCapShields, (e) => {
            const player = pickSeat(e.player);
            const maxDamage = count(e.maxDamage);
            return player && maxDamage !== undefined
                ? { player, maxDamage }
                : undefined;
        })
    );
    set(
        out,
        "combatDamageImmunity",
        list(raw.combatDamageImmunity, (e) => {
            const permanent = normalizeZoneRef(e.permanent);
            const d = duration(e.duration);
            return permanent && d ? { permanent, duration: d } : undefined;
        })
    );
    set(
        out,
        "destroyReplacementShields",
        list(raw.destroyReplacementShields, (e) => {
            const permanent = normalizeZoneRef(e.permanent);
            const remaining = count(e.remaining);
            const d = duration(e.duration);
            return permanent && remaining !== undefined && d
                ? { permanent, remaining, duration: d }
                : undefined;
        })
    );
    set(
        out,
        "graveyardBoundRedirectThisTurn",
        list(raw.graveyardBoundRedirectThisTurn, (e) => {
            const owner = pickSeat(e.owner);
            if (!owner) return undefined;
            const entry: NonNullable<
                ScenarioDamageShields["graveyardBoundRedirectThisTurn"]
            >[number] = { owner };
            if (e.tagCounters !== undefined) {
                if (!isRecord(e.tagCounters)) return undefined;
                const counters: Record<string, number> = {};
                for (const [key, value] of Object.entries(e.tagCounters)) {
                    const n = count(value);
                    if (n === undefined) return undefined;
                    counters[key] = n;
                }
                entry.tagCounters = counters;
            }
            return entry;
        })
    );
    set(
        out,
        "drawLookReplacements",
        list(raw.drawLookReplacements, (e) => {
            const player = pickSeat(e.player);
            const x = count(e.x);
            return player && x !== undefined ? { player, x } : undefined;
        })
    );
    return Object.keys(out).length > 0 ? out : undefined;
}

/** CR 615 / 614.9 — a stored recipient: a seat, or a permanent reference. */
function normalizeShieldRecipient(
    raw: unknown
): ScenarioShieldRecipient | undefined {
    if (!isRecord(raw)) return undefined;
    if (raw.type === "player") {
        const seat = pickSeat(raw.seat);
        return seat ? { type: "player", seat } : undefined;
    }
    if (raw.type === "permanent") {
        const ref = normalizeZoneRef(raw.ref);
        return ref ? { type: "permanent", ref } : undefined;
    }
    return undefined;
}

/** CR 202.2 / 205.2 — a stored source filter: known colours and a known card
 *  type, at least one. */
function normalizeShieldSourceMatch(
    raw: unknown
): { colors?: Color[]; cardType?: CardType } | undefined {
    if (!isRecord(raw)) return undefined;
    const out: { colors?: Color[]; cardType?: CardType } = {};
    if (raw.colors !== undefined) {
        const colors = pickExactColors(raw.colors);
        if (!colors) return undefined;
        out.colors = colors;
    }
    if (raw.cardType !== undefined) {
        const cardType = pickCardType(raw.cardType);
        if (!cardType) return undefined;
        out.cardType = cardType;
    }
    return out;
}

/** One known `CardType`. */
function pickCardType(raw: unknown): CardType | undefined {
    return (CARD_TYPES as readonly unknown[]).includes(raw)
        ? (raw as CardType)
        : undefined;
}

/** CR 614.9 — one stored redirection, by kind. */
function normalizeDamageRedirection(
    e: Record<string, unknown>
):
    | NonNullable<ScenarioDamageShields["damageRedirections"]>[number]
    | undefined {
    const d = normalizeContinuousEffectDuration(e.duration);
    if (!d) return undefined;
    const remaining = pickNumber(e.remaining);
    const left =
        remaining !== undefined && Number.isInteger(remaining) && remaining >= 0
            ? remaining
            : undefined;
    switch (e.kind) {
        case "prevent-from-source-gain-life": {
            const source = normalizeZoneRef(e.source);
            const player = pickSeat(e.player);
            if (!source || !player) return undefined;
            const origin = pickString(e.origin);
            return {
                kind: e.kind,
                source,
                player,
                duration: d,
                ...(origin !== undefined ? { origin } : {}),
            };
        }
        case "to-self-redirect-to-owner": {
            const target = normalizeZoneRef(e.target);
            if (!target || left === undefined) return undefined;
            return { kind: e.kind, target, remaining: left, duration: d };
        }
        case "from-source-to-permanent-redirect": {
            const target = normalizeZoneRef(e.target);
            const redirectTo = normalizeShieldRecipient(e.redirectTo);
            if (!target || !redirectTo || left === undefined) return undefined;
            let source: ScenarioZoneObjectRef | undefined;
            if (e.source !== undefined) {
                source = normalizeZoneRef(e.source);
                if (!source) return undefined;
            }
            return {
                kind: e.kind,
                ...(source ? { source } : {}),
                target,
                redirectTo,
                remaining: left,
                duration: d,
            };
        }
        case "next-n-to-recipient-redirect": {
            const from = normalizeShieldRecipient(e.from);
            const redirectTo = normalizeShieldRecipient(e.redirectTo);
            if (!from || !redirectTo || left === undefined) return undefined;
            return {
                kind: e.kind,
                from,
                redirectTo,
                remaining: left,
                duration: d,
            };
        }
        case "reflect-to-source-controller": {
            const source = normalizeZoneRef(e.source);
            const player = pickSeat(e.player);
            if (!source || !player || left === undefined) return undefined;
            return {
                kind: e.kind,
                source,
                player,
                remaining: left,
                duration: d,
            };
        }
        default:
            return undefined;
    }
}

/** A list of `CardType`s, every member known; empty is a real value. */
function pickExactCardTypes(raw: unknown): CardType[] | undefined {
    return Array.isArray(raw) &&
        raw.every((t) => (CARD_TYPES as readonly unknown[]).includes(t))
        ? (raw as CardType[]).slice()
        : undefined;
}

/** A list of `Color`s, every member known; empty is a real value (CR 105.3 —
 *  an effect can make a coloured object colourless). */
function pickExactColors(raw: unknown): Color[] | undefined {
    return Array.isArray(raw) &&
        raw.every((c) => (ALL_COLORS as unknown[]).includes(c))
        ? (raw as Color[]).slice()
        : undefined;
}

/** CR 105.3 / 611.2a (issue #12830) — the colour ledger, kept WHOLE like every
 *  ledger: only its first row may be indefinite, because an indefinite set
 *  resolved after a timed one drops the timed rows (CR 613.7 — it is the
 *  newest), so no live ledger has one above a timed row. */
function normalizeColorSets(raw: unknown): ScenarioColorSet[] | undefined {
    const rows = normalizeLedgerRows(
        raw,
        (row): ScenarioColorSet | undefined => {
            if (!isRecord(row)) return undefined;
            const colors = pickExactColors(row.colors);
            if (!colors) return undefined;
            const out: ScenarioColorSet = { colors };
            if (row.duration !== undefined) {
                const duration = normalizeContinuousEffectDuration(
                    row.duration
                );
                if (!duration) return undefined;
                out.duration = duration;
            }
            return out;
        }
    );
    if (!rows) return undefined;
    for (let i = 1; i < rows.length; i++) {
        if (!rows[i].duration) return undefined;
    }
    return rows;
}

/** CR 205.1a / 611.2a (issue #12830) — the subtype sets, kept WHOLE: at most
 *  one indefinite and one timed, the engine's two records. */
function normalizeSubtypeSets(raw: unknown): ScenarioSubtypeSet[] | undefined {
    const rows = normalizeLedgerRows(
        raw,
        (row): ScenarioSubtypeSet | undefined => {
            if (!isRecord(row)) return undefined;
            const subtypes = pickExactStrings(row.subtypes);
            const restoreSubtypes = pickExactStrings(row.restoreSubtypes);
            if (!subtypes || !restoreSubtypes) return undefined;
            const out: ScenarioSubtypeSet = { subtypes, restoreSubtypes };
            if (row.duration !== undefined) {
                const duration = normalizeContinuousEffectDuration(
                    row.duration
                );
                if (!duration) return undefined;
                out.duration = duration;
            }
            if (row.family !== undefined) {
                // The engine records a family on the timed set only.
                if (row.family !== "creature" || !out.duration) {
                    return undefined;
                }
                out.family = "creature";
            }
            return out;
        }
    );
    if (!rows || rows.length > 2) return undefined;
    if (rows.length === 2 && !rows[0].duration === !rows[1].duration) {
        return undefined;
    }
    return rows;
}

/** A list of strings, every member a string; empty is a real value (a set
 *  can leave no subtype). */
function pickExactStrings(raw: unknown): string[] | undefined {
    return Array.isArray(raw) && raw.every((x) => typeof x === "string")
        ? (raw as string[]).slice()
        : undefined;
}

/** Issue #12715 — a stored ledger, kept only WHOLE: its rows replay in order
 *  and a later row outranks an earlier one (CR 613.7), so a ledger that lost a
 *  row would rebuild a different outcome rather than a smaller one. A
 *  malformed row drops the ledger. */
function normalizeLedgerRows<T>(
    raw: unknown,
    normalizeRow: (row: unknown) => T | undefined
): T[] | undefined {
    if (!Array.isArray(raw) || raw.length === 0) return undefined;
    const rows: T[] = [];
    for (let i = 0; i < raw.length; i++) {
        const row = normalizeRow(raw[i]);
        if (row === undefined) return undefined;
        rows.push(row);
    }
    return rows;
}

/** CR 205.4a — one supertype ledger row: a non-empty add or remove of known
 *  supertypes. */
function normalizeSupertypeChange(
    raw: unknown
): ScenarioSupertypeChange | undefined {
    if (!isRecord(raw)) return undefined;
    const known = (list: unknown): CardSupertype[] | undefined =>
        Array.isArray(list) &&
        list.length > 0 &&
        list.every((n) => (CARD_SUPERTYPES as readonly unknown[]).includes(n))
            ? (list as CardSupertype[])
            : undefined;
    const out: ScenarioSupertypeChange = {};
    if (raw.add !== undefined) {
        const add = known(raw.add);
        if (!add) return undefined;
        out.add = add;
    }
    if (raw.remove !== undefined) {
        const remove = known(raw.remove);
        if (!remove) return undefined;
        out.remove = remove;
    }
    return out.add || out.remove ? out : undefined;
}

/** CR 205.1a — one type-line set: a non-empty list of card types. */
function normalizeTypeLineSet(raw: unknown): CardType[] | undefined {
    if (!Array.isArray(raw) || raw.length === 0) return undefined;
    return raw.every((t) => (CARD_TYPES as readonly unknown[]).includes(t))
        ? (raw as CardType[])
        : undefined;
}

/** CR 612.2 — one text change: a land word or a colour word, with the
 *  boundary it ends at when timed (CR 611.2a). */
function normalizeTextChange(raw: unknown): ScenarioTextChange | undefined {
    if (!isRecord(raw)) return undefined;
    const from = pickString(raw.from);
    const to = pickString(raw.to);
    if (
        (raw.kind !== "land-type" && raw.kind !== "color-word") ||
        from === undefined ||
        to === undefined
    ) {
        return undefined;
    }
    const out: ScenarioTextChange = { kind: raw.kind, from, to };
    if (raw.duration !== undefined) {
        const duration = normalizeContinuousEffectDuration(raw.duration);
        if (!duration) return undefined;
        out.duration = duration;
    }
    return out;
}

/** CR 608.2h — one stored captured row, dropped WHOLE when its name or any
 *  slot is malformed: a row that lost a slot would read every later slot one
 *  place off. */
function normalizeCapturedBinding(
    raw: unknown
): ScenarioCapturedBinding | undefined {
    if (!isRecord(raw)) return undefined;
    const name = pickString(raw.name);
    if (name === undefined || !Array.isArray(raw.values)) return undefined;
    const values: ScenarioCapturedValue[] = [];
    for (let i = 0; i < raw.values.length; i++) {
        const value = normalizeCapturedValue(raw.values[i]);
        if (value === undefined) return undefined;
        values.push(value);
    }
    return { name, values };
}

function normalizeCapturedValue(
    raw: unknown
): ScenarioCapturedValue | undefined {
    if (!isRecord(raw)) return undefined;
    switch (raw.kind) {
        case "scalar": {
            const value = pickString(raw.value);
            return value === undefined ? undefined : { kind: "scalar", value };
        }
        case "player": {
            const seat = pickSeat(raw.seat);
            return seat === undefined ? undefined : { kind: "player", seat };
        }
        case "object": {
            const ref = normalizeZoneRef(raw.ref);
            return ref === undefined ? undefined : { kind: "object", ref };
        }
        default:
            return undefined;
    }
}

/** CR 305.1 / 614.12a — a declared land entry, kept or dropped whole: a
 *  malformed reference or stage leaves no entry rather than a different one. */
function normalizeLandEntry(raw: unknown): ScenarioLandEntry | undefined {
    if (!isRecord(raw)) return undefined;
    const land = normalizeZoneRef(raw.land);
    const player = pickSeat(raw.player);
    const awaiting =
        raw.awaiting === "as-enters" || raw.awaiting === "entry-payment"
            ? raw.awaiting
            : undefined;
    if (!land || !player || !awaiting) return undefined;
    const entry: ScenarioLandEntry = { land, player, awaiting };
    if (raw.face === "back") entry.face = "back";
    if (isRecord(raw.answers)) {
        const a = raw.answers;
        const answers: ScenarioLandEntryAnswers = {};
        if (Array.isArray(a.chosenSubtypes)) {
            answers.chosenSubtypes = a.chosenSubtypes.filter(
                (s): s is string => typeof s === "string"
            );
        }
        set(answers, "chosenName", pickString(a.chosenName));
        set(answers, "chosenPlayer", pickSeat(a.chosenPlayer));
        if (a.entersTapped === true) answers.entersTapped = true;
        if (isRecord(a.acceptedEntryCounters)) {
            answers.acceptedEntryCounters = Object.fromEntries(
                Object.entries(a.acceptedEntryCounters).filter(
                    (pair): pair is [string, number] =>
                        typeof pair[1] === "number"
                )
            );
        }
        if (Array.isArray(a.declinedEntryKeywords)) {
            answers.declinedEntryKeywords = a.declinedEntryKeywords.filter(
                (s): s is string => typeof s === "string"
            );
        }
        if (Object.keys(answers).length > 0) entry.answers = answers;
    }
    return entry;
}

/** A stored reference that names a card in a zone, never a stack index. */
function normalizeZoneRef(raw: unknown): ScenarioZoneObjectRef | undefined {
    const ref = normalizeObjectRef(raw);
    return ref && ref.zone !== "stack" ? ref : undefined;
}

/** CR 610.3 (issue #12466) — one stored exile-and-return record: dropped
 *  whole when its source or host is not a zone reference; a malformed
 *  attached or partner reference is dropped on its own. */
function normalizeExileHeld(raw: unknown): ScenarioExileHeld | undefined {
    if (!isRecord(raw)) return undefined;
    const source = normalizeZoneRef(raw.source);
    const host = normalizeZoneRef(raw.host);
    if (!source || !host) return undefined;
    const out: ScenarioExileHeld = { source, host };
    const refsOf = (list: unknown) =>
        Array.isArray(list)
            ? list.flatMap((entry) => {
                  const ref = normalizeZoneRef(entry);
                  return ref ? [ref] : [];
              })
            : [];
    const attached = refsOf(raw.attached);
    if (attached.length > 0) out.attached = attached;
    const partners = refsOf(raw.meldPartners);
    if (partners.length > 0) out.meldPartners = partners;
    set(out, "counters", pickCountRecord(raw.counters));
    if (raw.returnTapped === true) out.returnTapped = true;
    return out;
}

/** CR 603.7c — one stored payload value, or `undefined` when it is not one
 *  of the three kinds or names a stack object. */
function normalizeDelayedPayloadValue(
    raw: unknown
): ScenarioDelayedPayloadValue | undefined {
    if (!isRecord(raw)) return undefined;
    if (raw.kind === "player") {
        const seat = pickSeat(raw.seat);
        return seat ? { kind: "player", seat } : undefined;
    }
    if (raw.kind === "object") {
        const ref = normalizeZoneRef(raw.ref);
        return ref ? { kind: "object", ref } : undefined;
    }
    if (raw.kind === "objects" && Array.isArray(raw.refs)) {
        const refs = raw.refs.map((entry) => normalizeZoneRef(entry));
        if (refs.some((ref) => ref === undefined)) return undefined;
        return { kind: "objects", refs: refs as ScenarioZoneObjectRef[] };
    }
    return undefined;
}

/** The stored colours of a condition, each a `Color`. */
function pickColors(raw: unknown): Color[] | undefined {
    if (!Array.isArray(raw)) return undefined;
    const out = raw.filter((c): c is Color =>
        (ALL_COLORS as unknown[]).includes(c)
    );
    return out.length > 0 ? out : undefined;
}

/** CR 603.7a (issue #12470) — one stored delayed trigger: dropped whole when
 *  its card, trigger id, controller or timing is unreadable, or when a
 *  payload value or a reference is malformed — a trigger acting on half of
 *  what it captured is not the trigger the position held. */
function normalizeDelayedTrigger(
    raw: unknown
): ScenarioDelayedTrigger | undefined {
    if (!isRecord(raw)) return undefined;
    const card = pickString(raw.card);
    const triggerId = pickString(raw.triggerId);
    const controller = pickSeat(raw.controller);
    const timing = pickString(raw.timing);
    if (!card || triggerId === undefined || !controller) return undefined;
    if (!timing || !isDelayedTriggerTiming(timing)) return undefined;
    const out: ScenarioDelayedTrigger = { card, triggerId, controller, timing };
    set(out, "id", pickString(raw.id));
    if (raw.payload !== undefined) {
        if (!isRecord(raw.payload)) return undefined;
        const payload: Record<string, ScenarioDelayedPayloadValue> = {};
        for (const [key, value] of Object.entries(raw.payload)) {
            const lowered = normalizeDelayedPayloadValue(value);
            if (!lowered) return undefined;
            payload[key] = lowered;
        }
        if (Object.keys(payload).length > 0) out.payload = payload;
    }
    if (Array.isArray(raw.effects)) {
        out.effects = structuredClone(raw.effects) as EffectOp[];
    }
    set(out, "oracleText", pickString(raw.oracleText));
    set(out, "targetPlayer", pickSeat(raw.targetPlayer));
    set(out, "scheduledOnTurn", pickNumber(raw.scheduledOnTurn));
    set(out, "expiresAfterOwnTurn", pickNumber(raw.expiresAfterOwnTurn));
    if (isRecord(raw.targetRequirement)) {
        out.targetRequirement = structuredClone(
            raw.targetRequirement
        ) as unknown as TargetRequirement;
    }
    const refs = ["watch", "source", "reboundCard", "warpCard"] as const;
    for (let i = 0; i < refs.length; i++) {
        const key = refs[i];
        if (raw[key] === undefined) continue;
        const ref = normalizeZoneRef(raw[key]);
        if (!ref) return undefined;
        out[key] = ref;
    }
    set(out, "blockerColors", pickColors(raw.blockerColors));
    set(out, "preventedSourceColors", pickColors(raw.preventedSourceColors));
    // CR 603.7b — the head IS the event this timing waits for: without one the
    // stored trigger could never fire, and is not the one the position held.
    if (isRecord(raw.head) && pickString(raw.head.kind))
        out.head = structuredClone(raw.head) as unknown as TriggerHead;
    else if (timing === "this-turn-whenever") return undefined;
    return out;
}

/** CR 603.7 (issue #12470) — one stored lifegain watch, dropped whole when
 *  its watch, controller or duration is unreadable. */
function normalizeDamageTriggeredLifegain(
    raw: unknown
): ScenarioDamageTriggeredLifegain | undefined {
    if (!isRecord(raw)) return undefined;
    const watch = normalizeZoneRef(raw.watch);
    const controller = pickSeat(raw.controller);
    const duration = normalizeContinuousEffectDuration(raw.duration);
    if (!watch || !controller || !duration) return undefined;
    return { watch, controller, duration };
}

/** CR 400.7d — the stored cast-route facts, each field kept only when it
 *  reads as its own shape; a block with nothing left is an absence. */
function normalizeCastRoute(raw: unknown): ScenarioCastRoute | undefined {
    if (!isRecord(raw)) return undefined;
    const out: Record<string, unknown> = {};
    for (let i = 0; i < SCENARIO_CAST_ROUTE_KEYS.length; i++) {
        const key = SCENARIO_CAST_ROUTE_KEYS[i];
        const value = pickCastRouteValue(
            SCENARIO_CAST_ROUTE_FIELDS[key],
            raw[key]
        );
        if (castRouteValueCarried(value)) out[key] = value;
    }
    return Object.keys(out).length > 0 ? (out as ScenarioCastRoute) : undefined;
}

function pickCastRouteValue(
    shape: CastRouteFieldShape,
    value: unknown
): unknown {
    switch (shape) {
        case "flag":
            return pickBoolean(value);
        case "number":
            return pickNumber(value);
        case "counts":
            return pickCountRecord(value);
        case "strings":
            return pickStringArray(value);
        case "riders": {
            if (!Array.isArray(value)) return undefined;
            return value.flatMap((entry) => {
                if (!isRecord(entry)) return [];
                const sourceCardId = pickString(entry.sourceCardId);
                const abilityId = pickString(entry.abilityId);
                return sourceCardId !== undefined && abilityId !== undefined
                    ? [{ sourceCardId, abilityId }]
                    : [];
            });
        }
    }
}

function normalizeCard(raw: unknown): ScenarioCard | null {
    if (!isRecord(raw)) return null;
    const name = pickString(raw.name);
    if (name === undefined) return null;
    // `owner` defaults to "me" when absent/invalid — a tolerant load must not
    // throw on a malformed row (ADR 0044).
    const owner: "me" | "opp" = raw.owner === "opp" ? "opp" : "me";
    const card: ScenarioCard = { name, owner };

    const zone = pickString(raw.zone);
    if (zone !== undefined && (ZONES as readonly string[]).includes(zone)) {
        card.zone = zone as ScenarioCard["zone"];
    }
    set(card, "token", pickBoolean(raw.token));
    set(card, "tapped", pickBoolean(raw.tapped));
    set(card, "count", pickNumber(raw.count));
    set(card, "position", pickNumber(raw.position));
    set(card, "attachedTo", pickString(raw.attachedTo));
    set(card, "damageMarked", pickNumber(raw.damageMarked));
    set(card, "faceDown", pickBoolean(raw.faceDown));
    set(card, "cloaked", pickBoolean(raw.cloaked));
    set(card, "handle", pickString(raw.handle));
    set(card, "transformed", pickBoolean(raw.transformed));
    if (Array.isArray(raw.unlockedDoors)) {
        card.unlockedDoors = SPLIT_HALF_SIDES.filter((side) =>
            (raw.unlockedDoors as unknown[]).includes(side)
        );
    }
    set(card, "faceDownExile", pickBoolean(raw.faceDownExile));
    set(card, "castableFromExile", pickBoolean(raw.castableFromExile));
    set(card, "plotted", pickBoolean(raw.plotted));
    set(card, "warpExiled", pickBoolean(raw.warpExiled));
    set(card, "warped", pickBoolean(raw.warped));
    set(card, "reboundExiled", pickBoolean(raw.reboundExiled));
    set(card, "madnessExiled", pickBoolean(raw.madnessExiled));
    set(card, "adventured", pickBoolean(raw.adventured));
    set(
        card,
        "castableFromExileIncludesLand",
        pickBoolean(raw.castableFromExileIncludesLand)
    );
    set(card, "attackedLastTurn", pickBoolean(raw.attackedLastTurn));
    set(card, "summoningSick", pickBoolean(raw.summoningSick));
    // CR 106.4 / 603.3 / 502.1 (issue #3451) — the tap-state trio.
    set(card, "manaCommitted", pickBoolean(raw.manaCommitted));
    set(card, "tapTriggerCommitted", pickBoolean(raw.tapTriggerCommitted));
    set(card, "startedTurnUntapped", pickBoolean(raw.startedTurnUntapped));
    // CR 702.33d / 601.2h — the permanent's cast facts.
    set(card, "wasKicked", pickBoolean(raw.wasKicked));
    set(card, "kickerPayments", pickCountRecord(raw.kickerPayments));
    set(
        card,
        "unkickedCostPayments",
        pickCountRecord(raw.unkickedCostPayments)
    );
    set(
        card,
        "notedManaSpentOnCast",
        pickCountRecord(raw.notedManaSpentOnCast)
    );
    // CR 608.2h / 400.7 — a departed card's last known counters and its
    // this-turn graveyard stamp.
    set(card, "countersAtLeave", pickCountRecord(raw.countersAtLeave));
    set(
        card,
        "putIntoGraveyardThisTurn",
        raw.putIntoGraveyardThisTurn === "battlefield"
            ? "battlefield"
            : pickBoolean(raw.putIntoGraveyardThisTurn)
    );
    // CR 608.2n / 701.6a — the cast spell's graveyard record.
    set(card, "castSpellInGraveyard", pickBoolean(raw.castSpellInGraveyard));
    // CR 302.6 / 400.7 — the control-change break ledger's entry.
    set(
        card,
        "controlChangedThisTurn",
        pickBoolean(raw.controlChangedThisTurn)
    );
    // CR 702.74a — the evoked permanent's marker.
    set(card, "evoked", pickBoolean(raw.evoked));
    // CR 400.7d — the cast-route facts, each field read on its own.
    set(card, "castRoute", normalizeCastRoute(raw.castRoute));
    set(card, "history", normalizeCardHistory(raw.history));
    set(card, "zoneChange", normalizeZoneChange(raw.zoneChange));
    set(card, "cardChoices", normalizeCardChoices(raw.cardChoices));
    set(card, "castPermission", normalizeCastPermission(raw.castPermission));
    set(card, "prepared", pickBoolean(raw.prepared));
    set(card, "overlays", normalizeCardOverlays(raw.overlays));
    set(card, "combatRules", normalizeCardCombatRules(raw.combatRules));
    set(card, "turnStructure", normalizeCardTurnStructure(raw.turnStructure));
    set(card, "notedMana", normalizeNotedMana(raw.notedMana));
    set(card, "copyOf", pickString(raw.copyOf));
    const copyExcept = normalizeCopyExcept(raw.copyExcept);
    if (copyExcept) card.copyExcept = copyExcept;
    // CR 208.2 / 611.1 (issue #3459) — the animate call, dropped whole when
    // malformed (see `normalizeAnimation`).
    const animated = normalizeAnimation(raw.animated);
    if (animated) card.animated = animated;
    set(card, "timestamps", normalizeCardTimestamps(raw.timestamps));

    if (isRecord(raw.counters)) {
        const counters: Record<string, number> = {};
        for (const [key, value] of Object.entries(raw.counters)) {
            const n = pickNumber(value);
            if (n !== undefined) counters[key] = n;
        }
        card.counters = counters;
    }
    // CR 602.5 (issue #3448) — same tolerant shape as `counters` right above:
    // a `Record<string, number>` keyed by ability id, non-numeric values
    // dropped rather than thrown on (ADR 0044).
    if (isRecord(raw.activations)) {
        const activations: Record<string, number> = {};
        for (const [key, value] of Object.entries(raw.activations)) {
            const n = pickNumber(value);
            if (n !== undefined) activations[key] = n;
        }
        card.activations = activations;
    }
    // CR 608.2 (issue #3453) — same tolerant shape again, keyed by
    // triggered-ability id.
    if (isRecord(raw.abilityResolutions)) {
        const resolutions: Record<string, number> = {};
        for (const [key, value] of Object.entries(raw.abilityResolutions)) {
            const n = pickNumber(value);
            if (n !== undefined) resolutions[key] = n;
        }
        card.abilityResolutions = resolutions;
    }
    // CR 606.3 — a plain count; a non-number is dropped (ADR 0044).
    set(card, "loyaltyActivations", pickNumber(raw.loyaltyActivations));
    return card;
}

/**
 * Tolerant load (ADR 0044). Turn a raw, un-typechecked DB row spec into the
 * clean `debugSetupScenario` argument object: unknown fields are DROPPED and
 * missing ones are left out so the builder applies its own defaults. Never
 * throws — a wholly malformed spec degrades to an empty board (`{ cards: [] }`).
 * Card-name resolution is NOT done here; it is validated at save time (and by
 * the builder's `getCardByName`) so an unresolved name surfaces an error rather
 * than corrupting state.
 */
/** CR 611.2a (issue #3488) — one raw stored continuous-effect entry, read as
 *  tolerantly as every other branch of {@link normalizeScenarioSpec}: an entry
 *  missing any of the three facts that make it MEANINGFUL — what it applies
 *  to, who controls it, what it does — is DROPPED rather than thrown on or
 *  half-built. A half-built entry would rebuild a board nobody captured, which
 *  is the one failure a lowering exists to prevent. */
/** A seat literal, or undefined — the tolerant read of every `"me" | "opp"`
 *  field in the spec. */
function pickSeat(value: unknown): "me" | "opp" | undefined {
    return value === "me" || value === "opp" ? value : undefined;
}

/** A list of seat literals, in order; anything else in it is dropped, and a
 *  list left empty is an absence. */
function pickSeatList(value: unknown): ("me" | "opp")[] | undefined {
    if (!Array.isArray(value)) return undefined;
    const seats = value.flatMap((entry) => {
        const seat = pickSeat(entry);
        return seat ? [seat] : [];
    });
    return seats.length > 0 ? seats : undefined;
}

/** The Pass Until Action intents: an entry with no valid seat is dropped, and
 *  a baseline index that is no non-negative integer is dropped from it. */
function pickPassUntilActions(
    value: unknown
): ScenarioPassUntilAction[] | undefined {
    if (!Array.isArray(value)) return undefined;
    const intents = value.flatMap((entry): ScenarioPassUntilAction[] => {
        if (!isRecord(entry)) return [];
        const player = pickSeat(entry.player);
        if (!player) return [];
        const ignoredStack = Array.isArray(entry.ignoredStack)
            ? entry.ignoredStack.filter(
                  (i): i is number => Number.isInteger(i) && i >= 0
              )
            : [];
        return [{ player, ignoredStack }];
    });
    return intents.length > 0 ? intents : undefined;
}

/** CR 601.3 — one stored player-wide graveyard permission, dropped WHOLE when
 *  it names no seat or action, or when a restriction on it does not read:
 *  without that restriction it would license more than the spec states. */
function normalizeGraveyardPermission(
    raw: unknown
): ScenarioGraveyardPlayPermission | undefined {
    if (!isRecord(raw)) return undefined;
    const player = pickSeat(raw.player);
    const actions = pickStringArray(raw.actions)?.filter(
        (action): action is "play-land" | "cast" =>
            action === "play-land" || action === "cast"
    );
    if (!player || !actions?.length) return undefined;
    const cardTypes = pickStringArray(raw.cardTypes) as CardType[] | undefined;
    const maxManaValue = pickNumber(raw.maxManaValue);
    const oncePerTurn = readStoredFlag(raw.oncePerTurn);
    const yourTurnOnly = readStoredFlag(raw.yourTurnOnly);
    if (
        (raw.cardTypes !== undefined && !cardTypes) ||
        (raw.maxManaValue !== undefined && maxManaValue === undefined) ||
        oncePerTurn === null ||
        yourTurnOnly === null ||
        (raw.additionalCost !== undefined && raw.additionalCost !== "forage") ||
        (raw.entersWithCounter !== undefined &&
            raw.entersWithCounter !== "finality")
    ) {
        return undefined;
    }
    const out: ScenarioGraveyardPlayPermission = { player, actions };
    set(out, "source", normalizeZoneRef(raw.source));
    set(out, "cardTypes", cardTypes);
    set(out, "maxManaValue", maxManaValue);
    set(out, "oncePerTurn", oncePerTurn);
    set(out, "yourTurnOnly", yourTurnOnly);
    if (raw.additionalCost === "forage") out.additionalCost = "forage";
    if (raw.entersWithCounter === "finality")
        out.entersWithCounter = "finality";
    return out;
}

/** The player-wide permission fields (`scenarioCastPermissionFields`), read
 *  tolerantly. A use names a permission by index, so dropping a malformed
 *  permission renumbers the uses of the ones after it, and drops its own. */
function normalizeCastPermissionFields(
    raw: Record<string, unknown>,
    spec: ScenarioSpec
): void {
    const permissions: ScenarioGraveyardPlayPermission[] = [];
    const indexOf = new Map<number, number>();
    if (Array.isArray(raw.graveyardPlayPermissionThisTurn)) {
        raw.graveyardPlayPermissionThisTurn.forEach((entry, index) => {
            const permission = normalizeGraveyardPermission(entry);
            if (!permission) return;
            indexOf.set(index, permissions.length);
            permissions.push(permission);
        });
    }
    if (permissions.length > 0) {
        spec.graveyardPlayPermissionThisTurn = permissions;
    }
    if (Array.isArray(raw.graveyardPlayPermissionUsesThisTurn)) {
        const uses = raw.graveyardPlayPermissionUsesThisTurn.flatMap(
            (entry): ScenarioGraveyardPermissionUse[] => {
                if (!isRecord(entry)) return [];
                const player = pickSeat(entry.player);
                if (!player) return [];
                const source = normalizeZoneRef(entry.source);
                if (source) return [{ player, source }];
                const permission = indexOf.get(
                    pickNumber(entry.permission) ?? -1
                );
                return permission === undefined ? [] : [{ player, permission }];
            }
        );
        if (uses.length > 0) spec.graveyardPlayPermissionUsesThisTurn = uses;
    }
    if (isRecord(raw.outsideGamePlaysThisTurn)) {
        const plays: { me?: number; opp?: number } = {};
        set(plays, "me", pickNumber(raw.outsideGamePlaysThisTurn.me));
        set(plays, "opp", pickNumber(raw.outsideGamePlaysThisTurn.opp));
        if (Object.keys(plays).length > 0) {
            spec.outsideGamePlaysThisTurn = plays;
        }
    }
}

/** The client automation fields (`scenarioClientAutomationFields`), read
 *  tolerantly: a discard routing other than the two literals is dropped, and
 *  the Phase Stops go through the sanitiser the drain trusts. */
function normalizeClientAutomation(
    raw: Record<string, unknown>,
    spec: ScenarioSpec
): void {
    set(spec, "singleShotAutoPass", pickSeat(raw.singleShotAutoPass));
    set(spec, "autoPassPlayers", pickSeatList(raw.autoPassPlayers));
    set(spec, "queuedEndTurn", pickSeatList(raw.queuedEndTurn));
    set(spec, "passUntilAction", pickPassUntilActions(raw.passUntilAction));
    set(
        spec,
        "queuedPassUntilAction",
        pickPassUntilActions(raw.queuedPassUntilAction)
    );
    set(spec, "autoOrderSeats", pickSeatList(raw.autoOrderSeats));
    if (isRecord(raw.playerPreferences)) {
        const prefs: NonNullable<ScenarioSpec["playerPreferences"]> = {};
        for (const seat of ["me", "opp"] as const) {
            const entry = raw.playerPreferences[seat];
            if (!isRecord(entry)) continue;
            const routing = entry.discardRouting;
            prefs[seat] =
                routing === "library" || routing === "graveyard"
                    ? { discardRouting: routing }
                    : {};
        }
        if (prefs.me || prefs.opp) spec.playerPreferences = prefs;
    }
    if (isRecord(raw.seatSkipPrefs)) {
        const prefs: NonNullable<ScenarioSpec["seatSkipPrefs"]> = {};
        for (const seat of ["me", "opp"] as const) {
            const entry = raw.seatSkipPrefs[seat];
            if (isRecord(entry)) prefs[seat] = sanitizeSkipPrefs(entry);
        }
        if (prefs.me || prefs.opp) spec.seatSkipPrefs = prefs;
    }
}

/** A `trigger` entry's non-battlefield source, read off a raw stored row:
 *  a stack index BELOW the entry's own (CR 405.1), or a seat's graveyard or
 *  exile with an optional non-negative integer `nth` (CR 603.10a).
 *  `undefined` for any other shape. */
function normalizeTriggerSource(
    raw: unknown,
    index: number
): ScenarioTriggerSource | undefined {
    if (!isRecord(raw)) return undefined;
    if (raw.zone === "stack") {
        const at = pickNumber(raw.index);
        return at !== undefined && Number.isInteger(at) && at >= 0 && at < index
            ? { zone: "stack", index: at }
            : undefined;
    }
    if (raw.zone !== "graveyard" && raw.zone !== "exile") return undefined;
    const seat = pickSeat(raw.seat);
    const nth = pickNumber(raw.nth);
    if (seat === undefined) return undefined;
    if (
        raw.nth !== undefined &&
        (nth === undefined || !Number.isInteger(nth) || nth < 0)
    ) {
        return undefined;
    }
    return { zone: raw.zone, seat, ...(nth !== undefined ? { nth } : {}) };
}

/** CR 608.2h — a departed source's stored last known information, or
 *  `undefined` when a present field has the wrong type (the row is then
 *  dropped: a snapshot rebuilt without it resolves on other values). */
function normalizeSourceLki(raw: unknown): ScenarioSourceLki | undefined {
    if (!isRecord(raw)) return undefined;
    const lki: ScenarioSourceLki = {};
    const numbers = ["power", "damageMarked"] as const;
    for (const key of numbers) {
        if (raw[key] === undefined) continue;
        const n = pickNumber(raw[key]);
        if (n === undefined) return undefined;
        lki[key] = n;
    }
    const flags = ["tapped", "summoningSick"] as const;
    for (const key of flags) {
        if (raw[key] === undefined) continue;
        const flag = pickBoolean(raw[key]);
        if (flag === undefined) return undefined;
        lki[key] = flag;
    }
    return lki;
}

/**
 * CR 601.2c (issue #3513) — one announced target of a declared stack object,
 * read off a raw stored row. `undefined` means "not a target this vocabulary
 * can express", which drops the whole stack at the call site rather than the
 * slot: a target's INDEX is load-bearing (`illegalTargetSlots`,
 * `{ target: N }`), so a list one entry short is a different announcement.
 */
function normalizeStackTarget(raw: unknown): ScenarioStackTarget | undefined {
    if (!isRecord(raw)) return undefined;
    const nth = pickNumber(raw.nth);
    switch (raw.kind) {
        case "player": {
            const seat = pickSeat(raw.seat);
            return seat ? { kind: "player", seat } : undefined;
        }
        case "permanent":
        case "graveyard-card": {
            const name = pickString(raw.name);
            const seat = pickSeat(raw.seat);
            if (name === undefined || seat === undefined) return undefined;
            return {
                kind: raw.kind,
                name,
                seat,
                ...(nth !== undefined ? { nth } : {}),
            };
        }
        case "stack": {
            const index = pickNumber(raw.index);
            return index !== undefined ? { kind: "stack", index } : undefined;
        }
        default:
            return undefined;
    }
}

/** CR 400.1 (issue #3516) — one object reference an event carries, read off a
 *  raw stored row. `undefined` drops the whole stack at the call site: an
 *  event one field short is a different event. */
function normalizeObjectRef(raw: unknown): ScenarioObjectRef | undefined {
    if (!isRecord(raw)) return undefined;
    if (raw.zone === "stack") {
        const index = pickNumber(raw.index);
        return index !== undefined ? { zone: "stack", index } : undefined;
    }
    if (
        raw.zone !== "battlefield" &&
        raw.zone !== "graveyard" &&
        raw.zone !== "exile" &&
        raw.zone !== "hand"
    ) {
        return undefined;
    }
    const name = pickString(raw.name);
    const seat = pickSeat(raw.seat);
    if (name === undefined || seat === undefined) return undefined;
    const nth = pickNumber(raw.nth);
    return {
        zone: raw.zone,
        name,
        seat,
        ...(nth !== undefined ? { nth } : {}),
    };
}

/** CR 603.2 (issue #3516) — one field of a declared event, read off a raw
 *  stored row. */
function normalizeEventValue(raw: unknown): ScenarioEventValue | undefined {
    if (!isRecord(raw)) return undefined;
    switch (raw.kind) {
        case "scalar":
            // A scalar is whatever the event carried — a number, a boolean, a
            // phase, a type line. It has no identity in it (that is what makes
            // it a scalar), so there is nothing to validate beyond presence.
            return raw.value === undefined
                ? undefined
                : { kind: "scalar", value: raw.value };
        case "player": {
            const seat = pickSeat(raw.seat);
            return seat ? { kind: "player", seat } : undefined;
        }
        case "object": {
            const ref = normalizeObjectRef(raw.ref);
            return ref ? { kind: "object", ref } : undefined;
        }
        case "objects": {
            if (!Array.isArray(raw.refs)) return undefined;
            const refs = raw.refs.map((entry) => normalizeObjectRef(entry));
            if (refs.some((ref) => ref === undefined)) return undefined;
            return { kind: "objects", refs: refs as ScenarioObjectRef[] };
        }
        case "target": {
            const target = normalizeStackTarget(raw.target);
            return target ? { kind: "target", target } : undefined;
        }
        default:
            return undefined;
    }
}

/** CR 603.2 (issue #3516) — a declared firing event, read off a raw stored
 *  row. */
function normalizeTriggerEvent(raw: unknown): ScenarioTriggerEvent | undefined {
    if (!isRecord(raw)) return undefined;
    const type = pickString(raw.type);
    if (type === undefined) return undefined;
    if (raw.fields === undefined) return { type };
    if (!isRecord(raw.fields)) return undefined;
    const fields: Record<string, ScenarioEventValue> = {};
    for (const [key, value] of Object.entries(raw.fields)) {
        const lowered = normalizeEventValue(value);
        if (!lowered) return undefined;
        fields[key] = lowered;
    }
    return { type, fields };
}

/** CR 405.1 (issue #3513) — one declared stack object, read off a raw stored
 *  row. `undefined` drops the whole array, for the reason the call site
 *  states. */
function normalizeStackItem(
    raw: unknown,
    index: number
): ScenarioStackItem | undefined {
    if (!isRecord(raw)) return undefined;
    const kind =
        raw.kind === "spell" ||
        raw.kind === "ability" ||
        raw.kind === "trigger" ||
        raw.kind === "keywordTrigger"
            ? raw.kind
            : undefined;
    const name = pickString(raw.name);
    const controller = pickSeat(raw.controller);
    if (kind === undefined || name === undefined || controller === undefined) {
        return undefined;
    }
    if (kind === "keywordTrigger") {
        return normalizeKeywordTrigger(raw, name, controller);
    }
    // The two fields only a `keywordTrigger` carries: on any other kind the
    // row describes an object the builder has no branch for.
    if (raw.keyword !== undefined || raw.subject !== undefined) {
        return undefined;
    }
    const abilityId = pickString(raw.abilityId);
    // CR 602.2a / 603.2 — an `ability` and a `trigger` are both named BY an
    // ability id on their source's definition; a `spell` has none to name. The
    // builder throws on either mismatch, so a row carrying one is dropped here
    // rather than saved and blown up at load (ADR 0044).
    if (kind === "spell" ? abilityId !== undefined : abilityId === undefined) {
        return undefined;
    }
    // CR 603.2 (issue #3516) — a trigger is its event: the resolution reads
    // it, so a row without one describes an object that cannot resolve. The
    // other two kinds have no event to carry.
    const event = normalizeTriggerEvent(raw.event);
    if (kind === "trigger" ? event === undefined : raw.event !== undefined) {
        return undefined;
    }
    let targets: ScenarioStackTarget[] | undefined;
    if (Array.isArray(raw.targets)) {
        const lowered = raw.targets.map((entry) => normalizeStackTarget(entry));
        if (lowered.some((entry) => entry === undefined)) return undefined;
        if (lowered.length > 0) targets = lowered as ScenarioStackTarget[];
    }
    // CR 608.2 (issue #5525) — a checkpoint that is present but malformed
    // drops the ROW, like a malformed event does: a stack rebuilt without the
    // checkpoint resolves from the top and is a different position.
    let resolution: ScenarioResolutionCheckpoint | undefined;
    if (raw.resolution !== undefined) {
        resolution = normalizeResolutionCheckpoint(raw.resolution);
        if (resolution === undefined) return undefined;
    }
    // CR 702.85a / 405.1 — a trigger sourced from a spell on the stack names
    // it by an index BELOW its own; CR 603.10a — a trigger or an ability whose
    // source departed names the card in a graveyard or in exile. The builder
    // throws on any other shape, and on a permanent pin beside either, so the
    // row is dropped here instead.
    let source: ScenarioTriggerSource | undefined;
    if (raw.source !== undefined) {
        source = normalizeTriggerSource(raw.source, index);
        if (
            source === undefined ||
            (kind !== "trigger" &&
                (kind !== "ability" || source.zone === "stack")) ||
            raw.sourceSeat !== undefined ||
            raw.sourceNth !== undefined
        ) {
            return undefined;
        }
    }
    // CR 608.2h — last known information belongs to a DEPARTED source only.
    let sourceLki: ScenarioSourceLki | undefined;
    if (raw.sourceLki !== undefined) {
        sourceLki = normalizeSourceLki(raw.sourceLki);
        if (
            sourceLki === undefined ||
            source === undefined ||
            source.zone === "stack"
        ) {
            return undefined;
        }
    }
    const item: ScenarioStackItem = { kind, name, controller };
    set(item, "abilityId", abilityId);
    set(item, "event", event);
    set(item, "source", source);
    set(item, "sourceLki", sourceLki);
    set(item, "sourceSeat", pickSeat(raw.sourceSeat));
    set(item, "sourceNth", pickNumber(raw.sourceNth));
    set(item, "targets", targets);
    set(item, "x", pickNumber(raw.x));
    set(item, "castOffSorceryTiming", pickBoolean(raw.castOffSorceryTiming));
    // CR 601.2a / 601.2b — the cast facts only a SPELL carries (issue
    // #10405): an ability or a trigger is not cast, and the builder refuses
    // one declaring either, so the row is dropped here rather than at load.
    const castFromZone = pickCastFromZone(raw.castFromZone);
    const castModeFlags = SCENARIO_CAST_MODE_FLAGS.filter(
        (flag) => raw[flag] === true
    );
    // CR 702.34a / 702.133a — the stack-departure records, cast-only too.
    const departureFlags = SCENARIO_SPELL_DEPARTURE_FLAGS.filter(
        (flag) => raw[flag] === true
    );
    // CR 607.2q / 118.8 — the cost-payment record, also cast-only, save the
    // snapshot an ability paid or a trigger spread from its source. Present
    // and malformed drops the row: a spell rebuilt without the cards it
    // exiled counts a different number of them at resolution.
    let castExiled: ScenarioExiledCardRef[] | undefined;
    if (raw.castExiled !== undefined) {
        castExiled = normalizeExiledCardRefs(raw.castExiled);
        if (castExiled === undefined) return undefined;
    }
    let costSnapshot: ScenarioCostSnapshot | undefined;
    if (raw.additionalSacrificeSnapshot !== undefined) {
        costSnapshot = normalizeCostSnapshot(raw.additionalSacrificeSnapshot);
        if (costSnapshot === undefined) return undefined;
    }
    // CR 602.2b — the permanent an activation tapped, ability-only.
    let costTapped: ScenarioCostTapped | undefined;
    if (raw.costTapped !== undefined) {
        costTapped = normalizeCostTapped(raw.costTapped);
        if (costTapped === undefined || kind !== "ability") return undefined;
    }
    // CR 702.33 — the Kicker payment records, cast-only as well.
    const kickerPayments = pickCountRecord(raw.kickerPayments);
    const unkickedCostPayments = pickCountRecord(raw.unkickedCostPayments);
    // CR 702.27a / 702.88a / 106.6 / 702.62a / 702.47c / 601.2d — the cast
    // riders, cast-only too. A malformed list drops the row: a spell rebuilt
    // without its splice or its division resolves a different effect.
    const riderFlags = SCENARIO_SPELL_RIDER_FLAGS.filter(
        (flag) => raw[flag] === true
    );
    const hasteWhileControlledBy = pickSeat(raw.hasteWhileControlledBy);
    const originalCaster = pickSeat(raw.originalCaster);
    const actingPlayer = pickSeat(raw.actingPlayer);
    const restrictedXManaOwed = pickNumber(raw.restrictedXManaOwed);
    let splicedCardIds: string[] | undefined;
    if (raw.splicedCardIds !== undefined) {
        if (
            !Array.isArray(raw.splicedCardIds) ||
            !raw.splicedCardIds.every((id) => typeof id === "string")
        ) {
            return undefined;
        }
        splicedCardIds = [...(raw.splicedCardIds as string[])];
    }
    let targetAmounts: number[] | undefined;
    if (raw.targetAmounts !== undefined) {
        if (
            !Array.isArray(raw.targetAmounts) ||
            !raw.targetAmounts.every((n) => pickNumber(n) !== undefined) ||
            raw.targetAmounts.length !== (targets?.length ?? 0)
        ) {
            return undefined;
        }
        targetAmounts = [...(raw.targetAmounts as number[])];
    }
    if (
        kind !== "spell" &&
        (riderFlags.length > 0 ||
            hasteWhileControlledBy !== undefined ||
            originalCaster !== undefined ||
            actingPlayer !== undefined ||
            restrictedXManaOwed !== undefined ||
            splicedCardIds !== undefined ||
            targetAmounts !== undefined)
    ) {
        return undefined;
    }
    if (
        kind !== "spell" &&
        (castFromZone !== undefined ||
            castModeFlags.length > 0 ||
            departureFlags.length > 0 ||
            castExiled !== undefined ||
            // An ability's own snapshot, or a trigger's unless its source is
            // a spell on the stack, whose entry carries it (the builder's own
            // rule).
            (costSnapshot !== undefined &&
                kind !== "ability" &&
                (kind !== "trigger" || source?.zone === "stack")) ||
            kickerPayments !== undefined ||
            unkickedCostPayments !== undefined)
    ) {
        return undefined;
    }
    // CR 700.2a — chosen modes: a list of ids, and a span per instance. Present
    // and malformed drops the row: a modal object rebuilt without its modes
    // resolves the object's own body instead.
    let chosenModeIds: string[] | undefined;
    if (raw.chosenModeIds !== undefined) {
        if (
            !Array.isArray(raw.chosenModeIds) ||
            !raw.chosenModeIds.every((id) => typeof id === "string")
        ) {
            return undefined;
        }
        chosenModeIds = [...(raw.chosenModeIds as string[])];
    }
    let modeTargetCounts: number[] | undefined;
    if (raw.modeTargetCounts !== undefined) {
        if (
            !Array.isArray(raw.modeTargetCounts) ||
            !raw.modeTargetCounts.every((n) => pickNumber(n) !== undefined)
        ) {
            return undefined;
        }
        modeTargetCounts = [...(raw.modeTargetCounts as number[])];
    }
    set(item, "kickerPayments", kickerPayments);
    set(item, "unkickedCostPayments", unkickedCostPayments);
    set(item, "notedManaSpent", pickCountRecord(raw.notedManaSpent));
    set(item, "chosenModeIds", chosenModeIds);
    set(item, "modeTargetCounts", modeTargetCounts);
    set(item, "castFromZone", castFromZone);
    for (const flag of castModeFlags) item[flag] = true;
    for (const flag of departureFlags) item[flag] = true;
    for (const flag of riderFlags) item[flag] = true;
    set(item, "hasteWhileControlledBy", hasteWhileControlledBy);
    set(item, "originalCaster", originalCaster);
    set(item, "actingPlayer", actingPlayer);
    set(item, "restrictedXManaOwed", restrictedXManaOwed);
    set(item, "splicedCardIds", splicedCardIds);
    set(item, "targetAmounts", targetAmounts);
    if (kind === "spell" && isRecord(raw.grantedFlashback)) {
        item.grantedFlashback =
            raw.grantedFlashback as ScenarioStackItem["grantedFlashback"];
    }
    if (castExiled !== undefined && castExiled.length > 0) {
        item.castExiled = castExiled;
    }
    set(item, "additionalSacrificeSnapshot", costSnapshot);
    set(item, "costTapped", costTapped);
    set(item, "resolution", resolution);
    return item;
}

/** CR 607.2q — a stored list of cards exiled to pay a cost, or `undefined`
 *  when it is not a list of well-formed exile references. */
function normalizeExiledCardRefs(
    raw: unknown
): ScenarioExiledCardRef[] | undefined {
    if (!Array.isArray(raw)) return undefined;
    const refs: ScenarioExiledCardRef[] = [];
    for (const entry of raw) {
        if (!isRecord(entry)) return undefined;
        const name = pickString(entry.name);
        const seat = pickSeat(entry.seat);
        if (name === undefined || seat === undefined) return undefined;
        const nth = pickNumber(entry.nth);
        refs.push({ name, seat, ...(nth !== undefined ? { nth } : {}) });
    }
    return refs;
}

/** CR 602.2b / 608.2h — a stored cost-tapped record, or `undefined` when its
 *  `card` is not a zone reference or it names neither a card nor a last known
 *  power: a record with neither is one no rebuild can resolve. */
function normalizeCostTapped(raw: unknown): ScenarioCostTapped | undefined {
    if (!isRecord(raw)) return undefined;
    const tapped: ScenarioCostTapped = {};
    if (raw.card !== undefined) {
        const card = normalizeObjectRef(raw.card);
        if (card === undefined || card.zone === "stack") return undefined;
        tapped.card = card;
    }
    set(tapped, "lkiPower", pickNumber(raw.lkiPower));
    set(tapped, "lkiToughness", pickNumber(raw.lkiToughness));
    if (tapped.card === undefined && tapped.lkiPower === undefined) {
        return undefined;
    }
    return tapped;
}

/** CR 118.8 / 608.2h — a stored cost victim's snapshot, or `undefined` when
 *  it has no mana value or a `card` that is not a zone reference. */
function normalizeCostSnapshot(raw: unknown): ScenarioCostSnapshot | undefined {
    if (!isRecord(raw)) return undefined;
    const mv = pickNumber(raw.mv);
    if (mv === undefined) return undefined;
    const snapshot: ScenarioCostSnapshot = { mv };
    if (raw.card !== undefined) {
        const card = normalizeObjectRef(raw.card);
        if (card === undefined || card.zone === "stack") return undefined;
        snapshot.card = card;
    }
    // Arrays are kept as stored, EMPTY included: a snapshot is a value, and
    // an empty list is a real answer (CR 105.2c, a colourless victim), not
    // the field's absence.
    set(snapshot, "subtypes", pickStringList(raw.subtypes));
    set(snapshot, "power", pickNumber(raw.power));
    set(snapshot, "toughness", pickNumber(raw.toughness));
    set(
        snapshot,
        "colors",
        pickStringList(raw.colors)?.filter((color): color is Color =>
            (ALL_COLORS as readonly string[]).includes(color)
        )
    );
    set(snapshot, "types", pickStringList(raw.types));
    set(snapshot, "supertypes", pickStringList(raw.supertypes));
    return snapshot;
}

/** The strings of a stored array, EMPTY kept; `undefined` for a non-array. */
function pickStringList(value: unknown): string[] | undefined {
    return Array.isArray(value)
        ? value.filter((entry): entry is string => typeof entry === "string")
        : undefined;
}

/** CR 601.2a — a stored Cast Provenance zone, or `undefined` (hand, the
 *  omitted ordinary case, or an unknown value). */
function pickCastFromZone(
    raw: unknown
): ScenarioStackItem["castFromZone"] | undefined {
    return raw === "exile" ||
        raw === "graveyard" ||
        raw === "library" ||
        raw === "outsideGame"
        ? raw
        : undefined;
}

/**
 * An engine-owned keyword trigger (issue #9875; CR 702.88a, CR 702.35a,
 * CR 702.185a), read off a raw stored row. The item IS its keyword and its
 * subject, so a row missing either — or naming the subject outside the zone
 * the keyword's resolution looks in — is dropped. So is one carrying a field
 * of another kind (an ability id, an event, targets, X, a checkpoint): the
 * engine's builders write none of them, and the rebuild would discard it
 * silently.
 */
function normalizeKeywordTrigger(
    raw: Record<string, unknown>,
    name: string,
    controller: "me" | "opp"
): ScenarioStackItem | undefined {
    const keyword = pickString(raw.keyword);
    if (
        keyword === undefined ||
        !Object.prototype.hasOwnProperty.call(
            KEYWORD_TRIGGER_SUBJECT_ZONE,
            keyword
        )
    ) {
        return undefined;
    }
    const subject = normalizeObjectRef(raw.subject);
    if (
        subject === undefined ||
        subject.zone !==
            KEYWORD_TRIGGER_SUBJECT_ZONE[keyword as ScenarioKeywordTrigger]
    ) {
        return undefined;
    }
    if (
        raw.abilityId !== undefined ||
        raw.event !== undefined ||
        raw.targets !== undefined ||
        raw.x !== undefined ||
        raw.resolution !== undefined
    ) {
        return undefined;
    }
    return {
        kind: "keywordTrigger",
        name,
        controller,
        keyword: keyword as ScenarioKeywordTrigger,
        subject,
    };
}

/** CR 608.2 (issue #5525) — a declared resolution checkpoint, read
 *  off a raw stored row. */
function normalizeResolutionCheckpoint(
    raw: unknown
): ScenarioResolutionCheckpoint | undefined {
    if (!isRecord(raw)) return undefined;
    const step = pickNumber(raw.step);
    if (step === undefined) return undefined;
    const checkpoint: ScenarioResolutionCheckpoint = { step };
    if (raw.collected !== undefined) {
        if (!isRecord(raw.collected)) return undefined;
        const collected: Record<string, ScenarioEventValue[]> = {};
        for (const [key, values] of Object.entries(raw.collected)) {
            if (!Array.isArray(values)) return undefined;
            const lowered = values.map((entry) => normalizeEventValue(entry));
            if (lowered.some((value) => value === undefined)) return undefined;
            collected[key] = lowered as ScenarioEventValue[];
        }
        checkpoint.collected = collected;
    }
    return checkpoint;
}

function normalizeContinuousEffect(
    raw: unknown
): ScenarioContinuousEffect | null {
    if (!isRecord(raw)) return null;
    const affected = pickSeatNameLists(raw.affected);
    if (!affected) return null;
    const controller = pickString(raw.controller);
    if (controller !== "me" && controller !== "opp") return null;
    const payload = normalizeContinuousEffectPayload(raw.payload);
    if (!payload) return null;
    // CR 613.4 — layer 7 orders within SUBLAYERS, so a layer-7 entry naming
    // none has no defined position and is dropped; any other layer carrying
    // one is a shape the engine's `ContinuousEffectSlot` makes unrepresentable.
    const layer = pickNumber(raw.layer);
    const sublayer = pickString(raw.sublayer);
    let slot: ContinuousEffectSlot;
    if (layer === 7) {
        if (
            sublayer !== "7a" &&
            sublayer !== "7b" &&
            sublayer !== "7c" &&
            sublayer !== "7d"
        ) {
            return null;
        }
        slot = { layer: 7, sublayer };
    } else if (layer === 2 || layer === 3 || layer === 4 || layer === 5) {
        slot = { layer };
    } else if (layer === 6) {
        slot = { layer: 6 };
    } else {
        return null;
    }
    // CR 613.1f / 613.4 — the payload must belong to the slot. A validator
    // union cannot tie the two (each arm validates independently), and the
    // field is hand-authorable in a blade entry, where the wrong pairing is
    // not inert: a 7c `pt-modify` seeded into 7b applies BEFORE a `pt-set`
    // instead of after, silently changing the P/T it was written to state.
    if (!payloadBelongsInSlot(slot, payload)) return null;
    const entry: ScenarioContinuousEffect = {
        ...slot,
        affected,
        controller,
        payload,
    };
    const duration = normalizeContinuousEffectDuration(raw.duration);
    if (duration) entry.duration = duration;
    set(
        entry,
        "characteristicDefining",
        pickBoolean(raw.characteristicDefining)
    );
    set(entry, "timestamp", pickNumber(raw.timestamp));
    return entry;
}

/** CR 613 — whether a payload is one its layer can hold, and (in layer 7) one
 *  its SUBLAYER can: CR 613.4b is the P/T SET sublayer (7b), CR 613.4c the
 *  MODIFY one (7c) and CR 613.4d the SWITCH one (7d), and CR 613.1f is layer
 *  6's keyword in / keyword out / everything out. The lowering only ever
 *  writes the right pairing; this is the guard on the hand-authored half.
 *  CR 613.1d / 613.1e put the supertype and colour changes in layers 4 and 5. */
function payloadBelongsInSlot(
    slot: ContinuousEffectSlot,
    payload: ScenarioContinuousEffectPayload
): boolean {
    switch (payload.kind) {
        case "keyword-grant":
        case "keyword-remove":
        case "ability-loss":
            return slot.layer === 6;
        case "pt-set":
            return slot.layer === 7 && slot.sublayer === "7b";
        case "pt-modify":
            return slot.layer === 7 && slot.sublayer === "7c";
        case "pt-switch":
            return slot.layer === 7 && slot.sublayer === "7d";
        // Issue #12830 — supertypes are layer 4's, colours layer 5's.
        case "supertype-change":
            return slot.layer === 4;
        case "color-change":
            return slot.layer === 5;
    }
}

/** CR 611.2a — the stored `duration` of one entry. A record naming no
 *  recognised phase is an ABSENCE, which the builder reads as CR 611.2a's
 *  "no duration stated" (indefinite) — the same reading an omitted field
 *  gets, so a malformed value can never invent a boundary. */
function normalizeContinuousEffectDuration(
    raw: unknown
): ScenarioContinuousEffectDuration | undefined {
    if (!isRecord(raw)) return undefined;
    const phase = pickString(raw.phase);
    if (
        phase !== "end-of-turn" &&
        phase !== "end-of-combat" &&
        phase !== "upkeep" &&
        phase !== "untap"
    ) {
        return undefined;
    }
    const duration: ScenarioContinuousEffectDuration = { phase };
    set(duration, "skip", pickNumber(raw.skip));
    const player = pickString(raw.player);
    if (player === "me" || player === "opp") duration.player = player;
    return duration;
}

/** CR 613 — the stored `payload` of one entry, one branch per lowerable kind.
 *  An unrecognised kind (or one whose required fields are missing) drops the
 *  WHOLE entry: a registry entry with no payload does nothing, and seeding it
 *  would be a row in the rebuilt registry that the live board never had. */
function normalizeContinuousEffectPayload(
    raw: unknown
): ScenarioContinuousEffectPayload | undefined {
    if (!isRecord(raw)) return undefined;
    switch (pickString(raw.kind)) {
        case "pt-modify": {
            const power = pickNumber(raw.power);
            const toughness = pickNumber(raw.toughness);
            if (power === undefined || toughness === undefined)
                return undefined;
            return { kind: "pt-modify", power, toughness };
        }
        case "pt-set": {
            // CR 613.4b sets power AND/OR toughness — Island of Wak-Wak sets
            // power alone — so both halves stay independently optional, and an
            // entry setting NEITHER is no entry at all.
            const payload: ScenarioContinuousEffectPayload = { kind: "pt-set" };
            set(payload, "power", pickNumber(raw.power));
            set(payload, "toughness", pickNumber(raw.toughness));
            if (
                payload.power === undefined &&
                payload.toughness === undefined
            ) {
                return undefined;
            }
            return payload;
        }
        case "pt-switch":
            return { kind: "pt-switch" };
        case "keyword-grant": {
            const keyword = pickString(raw.keyword);
            if (keyword === undefined) return undefined;
            const payload: ScenarioContinuousEffectPayload = {
                kind: "keyword-grant",
                keyword,
            };
            const parameter = normalizeKeywordParameter(raw.parameter);
            if (parameter) payload.parameter = parameter;
            return payload;
        }
        case "keyword-remove": {
            const keyword = pickString(raw.keyword);
            if (keyword === undefined) return undefined;
            return { kind: "keyword-remove", keyword };
        }
        case "ability-loss":
            return { kind: "ability-loss" };
        case "supertype-change": {
            // CR 205.4a — a non-empty add or remove of known supertypes.
            const known = (list: unknown): CardSupertype[] | undefined =>
                Array.isArray(list) &&
                list.length > 0 &&
                list.every((n) =>
                    (CARD_SUPERTYPES as readonly unknown[]).includes(n)
                )
                    ? (list as CardSupertype[]).slice()
                    : undefined;
            const payload: ScenarioContinuousEffectPayload = {
                kind: "supertype-change",
            };
            if (raw.add !== undefined) {
                const add = known(raw.add);
                if (!add) return undefined;
                payload.add = add;
            }
            if (raw.remove !== undefined) {
                const remove = known(raw.remove);
                if (!remove) return undefined;
                payload.remove = remove;
            }
            return payload.add || payload.remove ? payload : undefined;
        }
        case "color-change": {
            // CR 105.3 — a SET replaces, an add unions; an empty set is
            // "becomes colourless", an empty add is no change at all.
            const payload: ScenarioContinuousEffectPayload = {
                kind: "color-change",
            };
            if (raw.set !== undefined) {
                const colorSet = pickExactColors(raw.set);
                if (!colorSet) return undefined;
                payload.set = colorSet;
            }
            if (raw.add !== undefined) {
                const add = pickExactColors(raw.add);
                if (!add || add.length === 0) return undefined;
                payload.add = add;
            }
            return payload.set || payload.add ? payload : undefined;
        }
        default:
            return undefined;
    }
}

/** CR 702 — a keyword grant's structured parameter. A malformed one is an
 *  ABSENCE (an unparameterised keyword), never a dropped entry: `keyword`
 *  stays the rendered form the ~ninety consult sites read, so the grant still
 *  means something without it. */
function normalizeKeywordParameter(
    raw: unknown
): ScenarioKeywordParameter | undefined {
    if (!isRecord(raw)) return undefined;
    switch (pickString(raw.kind)) {
        case "protection": {
            const qualities = pickStringArray(raw.qualities);
            return qualities ? { kind: "protection", qualities } : undefined;
        }
        case "landwalk": {
            const subtype = pickString(raw.subtype);
            return subtype ? { kind: "landwalk", subtype } : undefined;
        }
        case "count": {
            const count = pickNumber(raw.count);
            return count === undefined ? undefined : { kind: "count", count };
        }
        default:
            return undefined;
    }
}

export function normalizeScenarioSpec(raw: unknown): ScenarioSpec {
    if (!isRecord(raw)) return { cards: [] };
    const cards = Array.isArray(raw.cards)
        ? raw.cards
              .map(normalizeCard)
              .filter((c): c is ScenarioCard => c !== null)
        : [];
    const spec: ScenarioSpec = { cards };
    set(spec, "phase", pickString(raw.phase));
    set(spec, "landCount", pickNumber(raw.landCount));
    set(spec, "libraryCount", pickNumber(raw.libraryCount));
    set(spec, "turn", pickNumber(raw.turn));
    set(spec, "markLastDrawn", pickBoolean(raw.markLastDrawn));
    set(spec, "rngSeed", pickNumber(raw.rngSeed));
    if (isRecord(raw.poison)) {
        const poison: { me?: number; opp?: number } = {};
        set(poison, "me", pickNumber(raw.poison.me));
        set(poison, "opp", pickNumber(raw.poison.opp));
        spec.poison = poison;
    }
    if (isRecord(raw.speed)) {
        const speed: { me?: number; opp?: number } = {};
        set(speed, "me", pickNumber(raw.speed.me));
        set(speed, "opp", pickNumber(raw.speed.opp));
        spec.speed = speed;
    }
    if (isRecord(raw.enduringStory)) {
        const enduringStory: { me?: boolean; opp?: boolean } = {};
        set(enduringStory, "me", pickBoolean(raw.enduringStory.me));
        set(enduringStory, "opp", pickBoolean(raw.enduringStory.opp));
        spec.enduringStory = enduringStory;
    }
    if (isRecord(raw.life)) {
        const life: { me?: number; opp?: number } = {};
        set(life, "me", pickNumber(raw.life.me));
        set(life, "opp", pickNumber(raw.life.opp));
        spec.life = life;
    }
    if (isRecord(raw.experience)) {
        const experience: { me?: number; opp?: number } = {};
        set(experience, "me", pickNumber(raw.experience.me));
        set(experience, "opp", pickNumber(raw.experience.opp));
        spec.experience = experience;
    }
    if (isRecord(raw.energy)) {
        const energy: { me?: number; opp?: number } = {};
        set(energy, "me", pickNumber(raw.energy.me));
        set(energy, "opp", pickNumber(raw.energy.opp));
        spec.energy = energy;
    }
    if (isRecord(raw.landsPlayed)) {
        const landsPlayed: { me?: number; opp?: number } = {};
        set(landsPlayed, "me", pickNumber(raw.landsPlayed.me));
        set(landsPlayed, "opp", pickNumber(raw.landsPlayed.opp));
        spec.landsPlayed = landsPlayed;
    }
    if (isRecord(raw.extraLandDropsThisTurn)) {
        const pair: { me?: number; opp?: number } = {};
        set(pair, "me", pickNumber(raw.extraLandDropsThisTurn.me));
        set(pair, "opp", pickNumber(raw.extraLandDropsThisTurn.opp));
        spec.extraLandDropsThisTurn = pair;
    }
    if (isRecord(raw.spellsCastThisTurn)) {
        const pair: { me?: number; opp?: number } = {};
        set(pair, "me", pickNumber(raw.spellsCastThisTurn.me));
        set(pair, "opp", pickNumber(raw.spellsCastThisTurn.opp));
        spec.spellsCastThisTurn = pair;
    }
    if (isRecord(raw.spellsCastThisGame)) {
        const pair: { me?: number; opp?: number } = {};
        set(pair, "me", pickNumber(raw.spellsCastThisGame.me));
        set(pair, "opp", pickNumber(raw.spellsCastThisGame.opp));
        spec.spellsCastThisGame = pair;
    }
    set(spec, "stormCount", pickNumber(raw.stormCount));
    // CR 120.3a / 119.3 / 700.4 / 508.1a (issue #3453) — the retrospective
    // per-turn tallies, read off a raw stored row exactly like the pairs
    // above; a field normalize does not read is a field the editor deletes on
    // the next save (`scenario-spec-ownership.ts`).
    for (const key of [
        "damageDealtToPlayerThisTurn",
        "artifactDamageToPlayerThisTurn",
        "lifeGainedThisTurn",
    ] as const) {
        const rawPair = raw[key];
        if (isRecord(rawPair)) {
            const pair: { me?: number; opp?: number } = {};
            set(pair, "me", pickNumber(rawPair.me));
            set(pair, "opp", pickNumber(rawPair.opp));
            spec[key] = pair;
        }
    }
    set(spec, "deathsThisTurn", pickNumber(raw.deathsThisTurn));
    set(
        spec,
        "permanentsToGraveyardThisTurn",
        pickNumber(raw.permanentsToGraveyardThisTurn)
    );
    set(
        spec,
        "creatureAttackedThisTurn",
        pickBoolean(raw.creatureAttackedThisTurn)
    );
    // CR 508.1c / 500.1 / 207.2c (issue #3450) — the turn-history trio. The
    // two flag pairs are tolerant the way the numeric pairs above are: a
    // non-boolean is DROPPED rather than passed through, because the builder
    // writes the value straight onto `PlayerState` and a truthy string would
    // read as "this seat took a qualifying action".
    for (const key of [
        "qualifyingActionThisTurn",
        "qualifyingActionLastTurn",
        "revolt",
        "landfall",
        "cannotPlayLandsThisTurn",
        "cityBlessing",
        "cannotActivateAbilitiesThisTurn",
        "spellCounterImmunityThisTurn",
        "nextSpellCounterImmunityThisTurn",
        "playerProtectionFromEverything",
        "namedLibrary",
    ] as const) {
        const rawPair = raw[key];
        if (!isRecord(rawPair)) continue;
        const pair: { me?: boolean; opp?: boolean } = {};
        set(pair, "me", pickBoolean(rawPair.me));
        set(pair, "opp", pickBoolean(rawPair.opp));
        spec[key] = pair;
    }
    if (isRecord(raw.hiddenHand)) {
        const pair: { me?: number; opp?: number } = {};
        set(pair, "me", pickNumber(raw.hiddenHand.me));
        set(pair, "opp", pickNumber(raw.hiddenHand.opp));
        spec.hiddenHand = pair;
    }
    if (isRecord(raw.turnsTaken)) {
        const pair: { me?: number; opp?: number } = {};
        set(pair, "me", pickNumber(raw.turnsTaken.me));
        set(pair, "opp", pickNumber(raw.turnsTaken.opp));
        spec.turnsTaken = pair;
    }
    if (isRecord(raw.mulligansTaken)) {
        const pair: { me?: number; opp?: number } = {};
        set(pair, "me", pickNumber(raw.mulligansTaken.me));
        set(pair, "opp", pickNumber(raw.mulligansTaken.opp));
        spec.mulligansTaken = pair;
    }
    const turnHistory = normalizeTurnHistory(raw.turnHistory);
    if (turnHistory) spec.turnHistory = turnHistory;
    const activePlayer = pickString(raw.activePlayer);
    if (activePlayer === "me" || activePlayer === "opp") {
        spec.activePlayer = activePlayer;
    }
    const startingPlayer = pickString(raw.startingPlayer);
    if (startingPlayer === "me" || startingPlayer === "opp") {
        spec.startingPlayer = startingPlayer;
    }
    const priority = pickString(raw.priority);
    if (priority === "me" || priority === "opp") spec.priority = priority;
    if (isRecord(raw.turnControl)) {
        const controlled = pickString(raw.turnControl.controlled);
        const controller = pickString(raw.turnControl.controller);
        if (
            (controlled === "me" || controlled === "opp") &&
            (controller === "me" || controller === "opp")
        ) {
            spec.turnControl = { controlled, controller };
        }
    }
    set(spec, "passCount", pickNumber(raw.passCount));
    // CR 508.1 / 509.1 (issue #3458) — a declared combat. Tolerant like every
    // branch here: a malformed blocker entry is skipped, never thrown on, and
    // a `combat` that normalizes to nothing at all is left off the spec so it
    // reads exactly as the absence the builder defaults from.
    if (isRecord(raw.combat)) {
        const combat: NonNullable<ScenarioSpec["combat"]> = {};
        set(combat, "attackers", pickCombatantRefs(raw.combat.attackers));
        set(combat, "confirmed", pickBoolean(raw.combat.confirmed));
        set(
            combat,
            "blockersConfirmed",
            pickBoolean(raw.combat.blockersConfirmed)
        );
        set(
            combat,
            "attackedThisTurn",
            pickSeatCombatantRefs(raw.combat.attackedThisTurn)
        );
        set(
            combat,
            "blockedThisTurn",
            pickSeatCombatantRefs(raw.combat.blockedThisTurn)
        );
        if (Array.isArray(raw.combat.blockers)) {
            const blockers = raw.combat.blockers
                .map((entry) => normalizeBlocker(entry))
                .filter((entry): entry is NonNullable<typeof entry> => !!entry);
            if (blockers.length > 0) combat.blockers = blockers;
        }
        set(
            combat,
            "departed",
            normalizeDepartedCombatants(raw.combat.departed)
        );
        set(
            combat,
            "attackTargets",
            normalizeAttackTargets(raw.combat.attackTargets)
        );
        set(combat, "exerted", pickIndexList(raw.combat.exerted));
        set(combat, "enlists", normalizeEnlists(raw.combat.enlists));
        set(
            combat,
            "pendingBlocker",
            pickCombatantRef(raw.combat.pendingBlocker)
        );
        set(combat, "attackTax", normalizeAttackTax(raw.combat.attackTax));
        set(combat, "bands", normalizeBands(raw.combat.bands));
        set(combat, "damage", normalizeOpenDamage(raw.combat.damage));
        if (Object.keys(combat).length > 0) spec.combat = combat;
    }
    // CR 106.4 / 106.6 (issue #3460) — floating mana, read off a raw stored row
    // as tolerantly as every branch above: a malformed colour entry or unit is
    // dropped rather than thrown on, and a pair that normalizes to nothing at
    // all is left off the spec so it reads as the absence the builder defaults
    // from (both pools empty).
    if (isRecord(raw.manaPool)) {
        const pair: NonNullable<ScenarioSpec["manaPool"]> = {};
        set(pair, "me", pickManaRecord(raw.manaPool.me));
        set(pair, "opp", pickManaRecord(raw.manaPool.opp));
        if (pair.me || pair.opp) spec.manaPool = pair;
    }
    if (isRecord(raw.restrictedMana)) {
        const pair: NonNullable<ScenarioSpec["restrictedMana"]> = {};
        set(pair, "me", pickRestrictedMana(raw.restrictedMana.me));
        set(pair, "opp", pickRestrictedMana(raw.restrictedMana.opp));
        if (pair.me || pair.opp) spec.restrictedMana = pair;
    }
    // CR 601.3b — the cast-timing flash grants. An entry with no valid seat is
    // dropped, and card types the engine does not know are filtered out.
    if (Array.isArray(raw.castTimingFlashGrants)) {
        const grants = raw.castTimingFlashGrants
            .map((entry) => normalizeCastTimingFlashGrant(entry))
            .filter((entry): entry is ScenarioCastTimingFlashGrant => !!entry);
        if (grants.length > 0) spec.castTimingFlashGrants = grants;
    }
    // CR 601.3 / 611.2a — the cast locks and the player restrictions. An
    // entry with no valid seat or kind is dropped.
    if (Array.isArray(raw.cannotCastSpellsThisTurn)) {
        const locks = raw.cannotCastSpellsThisTurn
            .map((entry) => normalizeCastLock(entry))
            .filter((entry): entry is ScenarioCastLock => !!entry);
        if (locks.length > 0) spec.cannotCastSpellsThisTurn = locks;
    }
    if (Array.isArray(raw.playerRestrictions)) {
        const restrictions = raw.playerRestrictions
            .map((entry) => normalizePlayerRestriction(entry))
            .filter((entry): entry is ScenarioPlayerRestriction => !!entry);
        if (restrictions.length > 0) spec.playerRestrictions = restrictions;
    }
    // CR 402.2 — a hand size override is a non-negative count or "unlimited".
    if (isRecord(raw.maxHandSizeOverride)) {
        const pair: NonNullable<ScenarioSpec["maxHandSizeOverride"]> = {};
        set(pair, "me", pickHandSize(raw.maxHandSizeOverride.me));
        set(pair, "opp", pickHandSize(raw.maxHandSizeOverride.opp));
        if (pair.me !== undefined || pair.opp !== undefined) {
            spec.maxHandSizeOverride = pair;
        }
    }
    normalizeClientAutomation(raw, spec);
    normalizeCastPermissionFields(raw, spec);
    // CR 113.1b — the player-granted abilities. An entry with no valid seat,
    // card, ability id or duration is dropped.
    if (Array.isArray(raw.grantedAbilities)) {
        const grants = raw.grantedAbilities
            .map((entry) => normalizeGrantedAbility(entry))
            .filter((entry): entry is ScenarioGrantedAbility => !!entry);
        if (grants.length > 0) spec.grantedAbilities = grants;
    }
    // CR 114.2 — the emblems: an entry with no valid seat or no key is
    // dropped. An unknown key is kept, and the builder names it.
    if (Array.isArray(raw.emblems)) {
        const emblems = raw.emblems.flatMap((entry): ScenarioEmblem[] => {
            if (!isRecord(entry)) return [];
            const owner = pickSeat(entry.owner);
            const emblem = pickString(entry.emblem);
            if (!owner || !emblem) return [];
            const kept: ScenarioEmblem = { owner, emblem };
            set(kept, "timestamp", pickNumber(entry.timestamp));
            set(kept, "temptations", pickNumber(entry.temptations));
            return [kept];
        });
        if (emblems.length > 0) spec.emblems = emblems;
    }
    // CR 726.1 / 726.3 — the monarch's seat, the crown-change count and the
    // watches, each entry kept or dropped whole.
    set(spec, "monarch", pickSeat(raw.monarch));
    // CR 732.1 — the day/night designation.
    if (raw.dayNight === "day" || raw.dayNight === "night")
        spec.dayNight = raw.dayNight;
    set(spec, "monarchCrownings", pickNumber(raw.monarchCrownings));
    if (Array.isArray(raw.monarchReturnWatch)) {
        const watches = raw.monarchReturnWatch.flatMap(
            (entry): ScenarioMonarchReturnWatch[] => {
                if (!isRecord(entry)) return [];
                const source = normalizeZoneRef(entry.source);
                const controller = pickSeat(entry.controller);
                return source && controller ? [{ source, controller }] : [];
            }
        );
        if (watches.length > 0) spec.monarchReturnWatch = watches;
    }
    // CR 610.3 (issue #12466) — the exile-and-return records, each kept or
    // dropped whole.
    if (Array.isArray(raw.exileHeld)) {
        const held = raw.exileHeld
            .map((entry) => normalizeExileHeld(entry))
            .filter((entry): entry is ScenarioExileHeld => !!entry);
        if (held.length > 0) spec.exileHeld = held;
    }
    // CR 603.7a (issue #12470) — the delayed triggers and turn-scoped trigger
    // state, each entry kept or dropped whole.
    if (Array.isArray(raw.delayedTriggers)) {
        const pending = raw.delayedTriggers
            .map((entry) => normalizeDelayedTrigger(entry))
            .filter((entry): entry is ScenarioDelayedTrigger => !!entry);
        if (pending.length > 0) spec.delayedTriggers = pending;
    }
    if (Array.isArray(raw.turnScopedTriggerGrants)) {
        const seats = raw.turnScopedTriggerGrants
            .map((entry) => pickSeat(entry))
            .filter((seat): seat is "me" | "opp" => !!seat);
        if (seats.length > 0) spec.turnScopedTriggerGrants = seats;
    }
    if (Array.isArray(raw.damageTriggeredLifegain)) {
        const watches = raw.damageTriggeredLifegain
            .map((entry) => normalizeDamageTriggeredLifegain(entry))
            .filter(
                (entry): entry is ScenarioDamageTriggeredLifegain => !!entry
            );
        if (watches.length > 0) spec.damageTriggeredLifegain = watches;
    }
    // CR 615 / 614 (issue #12476) — the standing shields, each entry kept or
    // dropped whole.
    const shields = normalizeDamageShields(raw.damageShields);
    if (shields) spec.damageShields = shields;
    set(spec, "combatRules", normalizeCombatRules(raw.combatRules));
    set(spec, "turnStructure", normalizeTurnStructure(raw.turnStructure));
    set(spec, "manaModifiers", normalizeManaModifiers(raw.manaModifiers));
    // CR 611.2a / 613 (issue #3488) — the registry entries a resolved spell
    // left behind. Tolerant like every branch above: a malformed entry is
    // skipped rather than thrown on, and a list that normalizes to nothing at
    // all is left off the spec so it reads as the absence the builder defaults
    // from (no entries seeded).
    if (Array.isArray(raw.continuousEffects)) {
        const entries = raw.continuousEffects
            .map((entry) => normalizeContinuousEffect(entry))
            .filter((entry): entry is ScenarioContinuousEffect => !!entry);
        if (entries.length > 0) spec.continuousEffects = entries;
    }
    // CR 405.1 / 601.2c (issue #3513) — the declared stack. Tolerant like every
    // branch above, and FAIL-CLOSED as a whole like the lowering that produces
    // it: a malformed entry drops the WHOLE array rather than a position one
    // object short, because the order is the LIFO semantics and a
    // `{ kind: "stack" }` reference is an INDEX into it — dropping one entry
    // would renumber the rest and silently re-point every reference above it.
    if (Array.isArray(raw.stack)) {
        const entries = raw.stack.map((entry, index) =>
            normalizeStackItem(entry, index)
        );
        if (
            entries.length > 0 &&
            entries.every((entry) => entry !== undefined)
        ) {
            spec.stack = entries as ScenarioStackItem[];
        }
    }
    // CR 603.3d — meaningless without a stack to announce on, so dropped with
    // it: the rebuild would throw on a flag with no trigger behind it.
    if (spec.stack !== undefined && raw.triggerTargetAnnouncement === true) {
        spec.triggerTargetAnnouncement = true;
    }
    set(spec, "landEntry", normalizeLandEntry(raw.landEntry));
    if (isRecord(raw.companion)) {
        const name = pickString(raw.companion.name);
        if (name !== undefined) {
            const companion: {
                name: string;
                owner?: "me" | "opp";
                used?: boolean;
            } = { name };
            const owner = pickString(raw.companion.owner);
            if (owner === "me" || owner === "opp") companion.owner = owner;
            set(companion, "used", pickBoolean(raw.companion.used));
            spec.companion = companion;
        }
    }
    if (Array.isArray(raw.outsideGame)) {
        const entries: { name: string; owner?: "me" | "opp" }[] = [];
        for (const entry of raw.outsideGame) {
            if (!isRecord(entry)) continue;
            const name = pickString(entry.name);
            if (name === undefined) continue;
            const owner = pickString(entry.owner);
            entries.push(
                owner === "me" || owner === "opp" ? { name, owner } : { name }
            );
        }
        if (entries.length > 0) spec.outsideGame = entries;
    }
    return spec;
}

/**
 * Collect the names in a spec that DON'T resolve to a real card in the
 * catalogue, using an injected lookup (`tryGetCardByName`) so this module stays
 * free of a direct registry import and safe to pull into the frontend bundle.
 * The save path rejects a spec with any unresolved name (ADR 0044: "an
 * unresolved card is rejected before write"). Also scans `attachedTo` / `copyOf`
 * host references, which the builder likewise resolves by name.
 */
export function collectUnresolvedCardNames(
    spec: ScenarioSpec,
    resolves: (name: string) => boolean,
    /** Resolver for TOKEN references (`card.token === true`, and an
     *  `attachedTo` host that names a token rather than a card) — injected the
     *  same way as `resolves` so this module stays registry-free. Defaults to
     *  "no token resolves", which fails LOUD at a call site that hasn't been
     *  taught about tokens rather than waving an unloadable row through. */
    resolvesToken: (name: string) => boolean = () => false
): string[] {
    // CR 708.6 — a PERMANENT reference (`attachedTo`, the combat and
    // affected-permanent lists) equal to a face-down entry's handle names that
    // permanent, exactly as the builder binds it, so it vouches like a name.
    // Never an entry's own `name` or `copyOf`: those create an object.
    const handles = new Set(
        spec.cards.flatMap((card) => (card.handle ? [card.handle] : []))
    );
    const resolvesPermanent = (name: string) =>
        handles.has(name) || resolves(name) || resolvesToken(name);
    const unresolved = new Set<string>();
    for (const card of spec.cards) {
        if (card.token) {
            // CR 707.2 / 111.1 — a token created AS a copy is placed from
            // `copyOf` (vouched for below); its `name` is not read.
            if (!card.copyOf && !resolvesToken(card.name)) {
                unresolved.add(card.name);
            }
        } else if (!resolves(card.name)) {
            unresolved.add(card.name);
        }
        // CR 303.4 / 701.3 — an Aura/Equipment host may itself be a token
        // (enchant a Saproling), so either resolution vouches for the name.
        if (card.attachedTo && !resolvesPermanent(card.attachedTo)) {
            unresolved.add(card.attachedTo);
        }
        // CR 707.2 — a copy presents the copiable values of what it copies,
        // and that may be a token or a nonmodal back face, whose identity is a
        // synthesized token definition: either resolution vouches.
        if (
            card.copyOf &&
            !resolves(card.copyOf) &&
            !resolvesToken(card.copyOf)
        ) {
            unresolved.add(card.copyOf);
        }
    }
    if (spec.companion && !resolves(spec.companion.name)) {
        unresolved.add(spec.companion.name);
    }
    // CR 508.1a / 509.1a (issue #3458) — the four combat name lists, which the
    // builder resolves by name exactly as it resolves an `attachedTo` host, and
    // throws on. Without them a row whose combat names an unresolvable card is
    // accepted at WRITE and throws at LOAD, which is the whole failure this
    // guard exists to prevent (ADR 0044). Either resolution vouches: an
    // attacking TOKEN is named by its catalogue key, like an Aura host.
    for (const ref of [
        ...(spec.combat?.attackers ?? []),
        ...(spec.combat?.blockers ?? []).map((entry) => entry.blocker),
        ...(spec.combat?.attackedThisTurn?.me ?? []),
        ...(spec.combat?.attackedThisTurn?.opp ?? []),
        ...(spec.combat?.blockedThisTurn?.me ?? []),
        ...(spec.combat?.blockedThisTurn?.opp ?? []),
        ...(spec.combat?.attackTargets ?? []).map((entry) => entry.target),
        ...(spec.combat?.enlists ?? []).map((entry) => entry.enlisted),
        ...(spec.combat?.pendingBlocker ? [spec.combat.pendingBlocker] : []),
        ...(spec.combat?.attackTax?.mana?.tapped ?? []),
        ...(spec.combat?.attackTax?.sacrifice?.picked ?? []),
        ...(spec.combat?.damage?.assignments ?? []).flatMap((entry) =>
            (entry.split ?? []).flatMap(({ to }) =>
                "permanent" in to ? [to.permanent] : []
            )
        ),
    ]) {
        const name = combatantRefName(ref);
        if (!resolvesPermanent(name)) unresolved.add(name);
    }
    // CR 506.4 (issue #10120) — the card a departed combatant was, which the
    // builder resolves and throws on like the four lists above. A card in a
    // zone, so a name: never a battlefield handle.
    for (const entry of [
        ...(spec.combat?.departed?.attackers ?? []),
        ...(spec.combat?.departed?.blockers ?? []),
    ]) {
        const name = entry.now?.name;
        if (name !== undefined && !resolves(name) && !resolvesToken(name)) {
            unresolved.add(name);
        }
    }
    // CR 611.2a (issue #3488) — the affected names of every lowered registry
    // entry, resolved by the builder exactly as a combat name is and thrown on
    // for the same reason: an entry whose permanent cannot be found would
    // rebuild a board missing the pump the capture was ABOUT. Vouched here so
    // an unloadable row is refused at WRITE rather than throwing at LOAD
    // (ADR 0044).
    for (const entry of spec.continuousEffects ?? []) {
        for (const name of [
            ...(entry.affected.me ?? []),
            ...(entry.affected.opp ?? []),
        ]) {
            if (!resolvesPermanent(name)) unresolved.add(name);
        }
    }
    // CR 405.1 / 601.2c (issue #3513) — every name a declared stack object
    // references: the spell's own card, an ability's SOURCE permanent, and the
    // permanent / graveyard targets each announcement carries. Vouched here for
    // the same reason the combat lists are (ADR 0044): `seedDeclaredStack`
    // THROWS on a name it cannot find, so a row naming an unresolvable card
    // would be accepted at WRITE and blow up at LOAD.
    //
    // A stack SPELL is a card, never a token — a token is not cast (CR 111.7) —
    // so `resolves` alone vouches for it. An ability's source and a permanent
    // target may both be tokens (a Vehicle token's crew ability, a Saproling
    // targeted by a Bolt), so those take either resolution, like an Aura host.
    for (const item of spec.stack ?? []) {
        if (item.kind === "spell") {
            if (!resolves(item.name)) unresolved.add(item.name);
        } else if (!resolves(item.name) && !resolvesToken(item.name)) {
            unresolved.add(item.name);
        }
        // CR 603.2 (issue #3516) — every name the firing event references,
        // vouched for the same reason: `seedDeclaredStack` rebuilds the event
        // by looking each one up, and throws on a name it cannot find. A
        // battlefield reference may be a token (a Wasp that triggered a death
        // watcher); one in a graveyard, exile or hand is a real card
        // (CR 111.7 — a token in any of those ceases to exist).
        for (const value of Object.values(item.event?.fields ?? {})) {
            const refs =
                value.kind === "object"
                    ? [value.ref]
                    : value.kind === "objects"
                      ? value.refs
                      : [];
            for (const ref of refs) {
                if (ref.zone === "stack") continue;
                const tokenOk = ref.zone === "battlefield";
                if (
                    !resolves(ref.name) &&
                    !(tokenOk && resolvesToken(ref.name))
                ) {
                    unresolved.add(ref.name);
                }
            }
        }
        // Issue #9875 — a keyword trigger's SUBJECT, vouched like an event
        // reference: only a battlefield one may be a token.
        if (item.subject && item.subject.zone !== "stack") {
            const tokenOk = item.subject.zone === "battlefield";
            if (
                !resolves(item.subject.name) &&
                !(tokenOk && resolvesToken(item.subject.name))
            ) {
                unresolved.add(item.subject.name);
            }
        }
        // CR 607.2q / 118.8 — the cost-payment record's references, vouched
        // the same way: an exiled card is a real card (CR 111.7), and only a
        // battlefield snapshot subject may be a token.
        for (const exiled of item.castExiled ?? []) {
            if (!resolves(exiled.name)) unresolved.add(exiled.name);
        }
        const costRefs = [
            item.additionalSacrificeSnapshot?.card,
            item.costTapped?.card,
        ];
        for (const victim of costRefs) {
            if (
                victim &&
                !resolves(victim.name) &&
                !(victim.zone === "battlefield" && resolvesToken(victim.name))
            ) {
                unresolved.add(victim.name);
            }
        }
        for (const target of item.targets ?? []) {
            if (target.kind === "permanent") {
                if (!resolves(target.name) && !resolvesToken(target.name)) {
                    unresolved.add(target.name);
                }
            } else if (target.kind === "graveyard-card") {
                // CR 111.7 — a token in a graveyard ceases to exist, so only a
                // real card can be named there.
                if (!resolves(target.name)) unresolved.add(target.name);
            }
        }
    }
    return [...unresolved];
}
