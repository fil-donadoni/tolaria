/**
 * Every trigger factory, the Trigger Head kinds that reach it, and where each
 * of its arguments lives in a Trigger Descriptor (ADR 0182 §3).
 *
 * The head vocabulary belongs to the engine: a kind carries every argument its
 * factory accepts, or this table names the argument as an exception with its
 * reason. Each row's `args` is keyed by the factory's own argument type, so a
 * factory that grows an argument is a type error here until the argument is
 * placed; `triggerFactoryTable.test.ts` reds a factory module with no row.
 *
 * Read by tests and by readers that want the vocabulary's coverage; the engine
 * never reads it — `expandCompiledTriggers` is the expansion seam.
 */

import type { AbilityActivatedTriggerArgs } from "./abilities/triggers/abilityActivatedTrigger";
import type { AttackerUnblockedTriggerArgs } from "./abilities/triggers/attackerUnblockedTrigger";
import type { AttacksOrBlocksTriggerArgs } from "./abilities/triggers/attacksOrBlocksTrigger";
import type { AttacksTriggerArgs } from "./abilities/triggers/attacksTrigger";
import type { BecameAttachedTriggerArgs } from "./abilities/triggers/becameAttachedTrigger";
import type { BecameTargetTriggerArgs } from "./abilities/triggers/becameTargetTrigger";
import type { BlockTriggerArgs } from "./abilities/triggers/blockTrigger";
import type { CardLeftGraveyardTriggerArgs } from "./abilities/triggers/cardLeftGraveyardTrigger";
import type { CardsExiledTriggerArgs } from "./abilities/triggers/cardsExiledTrigger";
import type { CardsPutIntoLibraryTriggerArgs } from "./abilities/triggers/cardsPutIntoLibraryTrigger";
import type { CounterAddedTriggerArgs } from "./abilities/triggers/counterAddedTrigger";
import type { CounterRemovedTriggerArgs } from "./abilities/triggers/counterRemovedTrigger";
import type { DamageDealtTriggerArgs } from "./abilities/triggers/damageDealtTrigger";
import type { DamageTakenTriggerArgs } from "./abilities/triggers/damageTakenTrigger";
import type { DiedTriggerArgs } from "./abilities/triggers/diedTrigger";
import type { DiscardTriggerArgs } from "./abilities/triggers/discardTrigger";
import type { DrawTriggerArgs } from "./abilities/triggers/drawTrigger";
import type { EnteredTriggerArgs } from "./abilities/triggers/enteredTrigger";
import type { EntersOrAttacksTriggerArgs } from "./abilities/triggers/entersOrAttacksTrigger";
import type { EntersOrLeavesTriggerArgs } from "./abilities/triggers/entersOrLeavesTrigger";
import type { EntersOrUpkeepTriggerArgs } from "./abilities/triggers/entersOrUpkeepTrigger";
import type { ExertedTriggerArgs } from "./abilities/triggers/exertedTrigger";
import type { ExpendTriggerArgs } from "./abilities/triggers/expendTrigger";
import type { ForagedTriggerArgs } from "./abilities/triggers/foragedTrigger";
import type { TargetsChosenTriggerArgs } from "./abilities/triggers/targetsChosenTrigger";
import type { CrimeCommittedTriggerArgs } from "./abilities/triggers/crimeCommittedTrigger";
import type { GiftGivenTriggerArgs } from "./abilities/triggers/giftGivenTrigger";
import type { SpellKickedTriggerArgs } from "./abilities/triggers/spellKickedTrigger";
import type { CardMilledTriggerArgs } from "./abilities/triggers/cardMilledTrigger";
import type { BecameMonstrousTriggerArgs } from "./abilities/triggers/becameMonstrousTrigger";
import type { GraveyardEntryTriggerArgs } from "./abilities/triggers/graveyardEntryTrigger";
import type { LandfallTriggerArgs } from "./abilities/triggers/landfallTrigger";
import type { LeftTriggerArgs } from "./abilities/triggers/leftTrigger";
import type { LibrarySearchedTriggerArgs } from "./abilities/triggers/librarySearchedTrigger";
import type { SelfGraveyardEntryTriggerArgs } from "./abilities/triggers/selfGraveyardEntryTrigger";
import type { LibraryToGraveyardTriggerArgs } from "./abilities/triggers/libraryToGraveyardTrigger";
import type { LifeChangedTriggerArgs } from "./abilities/triggers/lifeChangedTrigger";
import type { LifeLostTriggerArgs } from "./abilities/triggers/lifeLostTrigger";
import type { PhaseTriggerArgs } from "./abilities/triggers/phaseTrigger";
import type { SacrificeSelfWhenArgs } from "./abilities/triggers/sacrificeSelfWhenTrigger";
import type { SpellCastTriggerArgs } from "./abilities/triggers/spellCastTrigger";
import type { StateTriggerArgs } from "./abilities/triggers/stateTrigger";
import type { TappedTriggerArgs } from "./abilities/triggers/tappedTrigger";
import type { TokenCreatedTriggerArgs } from "./abilities/triggers/tokenCreatedTrigger";
import type { DoorUnlockedTriggerArgs } from "./abilities/triggers/doorUnlockedTrigger";
import type { TransformsTriggerArgs } from "./abilities/triggers/transformsTrigger";
import type { TurnedFaceUpTriggerArgs } from "./abilities/triggers/turnedFaceUpTrigger";
import type { UnionTriggerArgs } from "./abilities/triggers/unionTrigger";
import type { UntappedTriggerArgs } from "./abilities/triggers/untapTrigger";
import type { UpkeepDiscardOrElseArgs } from "./abilities/upkeepDiscardOrElse";
import type { cycledTrigger } from "./abilities/cycling";
import type { EnduringReturnArgs } from "./abilities/enduringReturn";
import type { classLevelGainedTrigger } from "./abilities/classLevels";
import type { TriggerDescriptor, TriggerHead } from "./compiledTriggers";

/** Where one factory argument lives in a Trigger Descriptor. */
export type ArgPlace =
    /** A field of the head (`TriggerHead`) — named by its field. */
    | { readonly head: string }
    /** A field of the descriptor beside the head. */
    | { readonly descriptor: keyof TriggerDescriptor }
    /** Fixed by the head kind, or computed by the expander from the head and
     *  the body — never authored. */
    | { readonly derived: string }
    /** No place in a head, and why. */
    | { readonly exception: string };

type ArgsOf<A> = { readonly [K in keyof A]-?: ArgPlace };

/** One factory: its export name, the head kinds the expander dispatches to it
 *  (empty: none yet) and the place of each of its arguments. */
export interface FactoryRow<A> {
    readonly factory: string;
    readonly kinds: readonly TriggerHead["kind"][];
    readonly args: ArgsOf<A>;
    /** Head fields the factory fixes itself, whatever its call says: the
     *  head the codemod writes carries them beside the kind. */
    readonly fixed?: Readonly<Record<string, unknown>>;
}

/** A keyword expander that builds its ability from the keyword (and its
 *  parameter, if any): the keyword is its authored form, not a head. A card
 *  that calls the factory instead of declaring the keyword migrates by hand
 *  to the bare `staticAbilities` string. */
export interface KeywordExpanderRow {
    readonly factory: string;
    readonly keywordExpander: string;
}

export type TriggerFactoryRow = FactoryRow<unknown> | KeywordExpanderRow;

const ID = { descriptor: "id" } as const;
const ORACLE = { descriptor: "oracleText" } as const;
const EFFECTS = { descriptor: "effects" } as const;
const TARGET = { descriptor: "targetRequirement" } as const;
/** CR 603.4 — the intervening "if" is the descriptor's `condition`, installed
 *  as both the firing-time and the resolution-time check. */
const CONDITION = { descriptor: "condition" } as const;
const RESOLVE = {
    exception:
        "an imperative body: ADR 0182 §4's declared `resolve` escape, never a head",
} as const;
const AI_EFFECTS = {
    exception:
        "the Bot's stand-in for a `resolve` body; a descriptor's `effects` value themselves",
} as const;
/** CR 700.2b — the descriptor's `modes`, on the heads whose factory takes
 *  them (entered, attacks, tapped, damage-dealt). */
const MODES = { descriptor: "modes" } as const;
/** The descriptor's `condition`, on a factory that never re-checks one as
 *  it resolves: the expansion refuses it rather than drop the CR 603.4
 *  re-check. */
const NO_RECHECK = {
    exception:
        "CR 603.4 — the factory re-checks no condition as the ability resolves, so the expansion refuses a descriptor condition instead of halving it",
} as const;
function row<A>(
    factory: string,
    kinds: readonly TriggerHead["kind"][],
    args: ArgsOf<A>,
    fixed?: Readonly<Record<string, unknown>>
): FactoryRow<A> {
    return fixed === undefined
        ? { factory, kinds, args }
        : { factory, kinds, args, fixed };
}

/** CR 603.2b — the upkeep pay-or-else factories all build
 *  `phaseTrigger({ phase: "UPKEEP", scope: "your" })`. */
const YOUR_UPKEEP = { phase: "UPKEEP", scope: "your" } as const;
/** The cost and prompt the factory folds into its body: the effects' `mayPay`
 *  Op (or the `resolve` closure's `requestMayPay`), which the descriptor
 *  carries verbatim as its body. */
const FOLDED_INTO_BODY = {
    derived:
        "CR 118.12a — folded by the factory into the body's `mayPay` (or `requestMayPay`), which the descriptor carries as its body",
} as const;
/** The decline consequence: a closure the descriptor cannot hold. */
const ON_DECLINE_CLOSURE = {
    exception:
        "CR 118.12a — the consequence of declining is a closure over the ability context: a descriptor holds no function, so the card writes its `resolve` (or the consequence as an `if` Op list) by hand",
} as const;

/** The common argument set of the effects-only factories. */
const COMMON_EFFECTS_ONLY = {
    id: ID,
    oracleText: ORACLE,
    condition: CONDITION,
    interveningIf: CONDITION,
    targetRequirement: TARGET,
    effects: EFFECTS,
} as const;

/**
 * Keyed by the factory module's path under `convex/cards/abilities/`; a module
 * holding several factories keys each `<path>#<factory>`. Every module of
 * `abilities/triggers/` but `shared.ts` has a row.
 */
export const TRIGGER_FACTORY_TABLE: Readonly<
    Record<string, TriggerFactoryRow>
> = {
    "triggers/abilityActivatedTrigger.ts": row<AbilityActivatedTriggerArgs>(
        "abilityActivatedTrigger",
        ["ability-activated", "loyalty-ability-activated"],
        {
            id: ID,
            oracleText: ORACLE,
            // CR 606.3 — loyalty-ability-activated fixes scope `yours` and
            // loyaltyAbility `true`: a loyalty ability's activator controls it.
            scope: { head: "scope" },
            filter: { head: "filter" },
            loyaltyAbility: { head: "loyaltyAbility" },
            condition: CONDITION,
            interveningIf: CONDITION,
            effects: EFFECTS,
            targetRequirement: TARGET,
            resolve: RESOLVE,
        }
    ),
    "triggers/attackerUnblockedTrigger.ts": row<AttackerUnblockedTriggerArgs>(
        "attackerUnblockedTrigger",
        ["attacks-unblocked"],
        {
            ...COMMON_EFFECTS_ONLY,
            scope: { head: "scope" },
            attacking: { head: "attacking" },
            oncePerEventBatch: { head: "oncePerEventBatch" },
            zone: { descriptor: "zone" },
        }
    ),
    "triggers/attacksOrBlocksTrigger.ts": row<AttacksOrBlocksTriggerArgs>(
        "attacksOrBlocksTrigger",
        ["attacks-or-blocks"],
        { ...COMMON_EFFECTS_ONLY, scope: { head: "scope" } }
    ),
    "triggers/attacksTrigger.ts": row<AttacksTriggerArgs>(
        "attacksTrigger",
        ["attacks"],
        {
            id: ID,
            oracleText: ORACLE,
            scope: { head: "scope" },
            filter: { head: "filter" },
            attacking: { head: "attacking" },
            attackersAtLeast: { head: "attackersAtLeast" },
            zone: { descriptor: "zone" },
            perAttacker: {
                derived:
                    "CR 508.3a — on for every scope but self, off under the head's oncePerEventBatch (CR 508.3d), alone (CR 506.5: the one declared attacker is the whole batch) or attackersAtLeast (CR 508.1: a count of the declaration)",
            },
            condition: {
                head: "whileSaddled / alone / withCounter / whileYouControl, ANDed with the descriptor's condition",
            },
            interveningIf: CONDITION,
            targetRequirement: TARGET,
            additionalTargetRequirements: {
                descriptor: "additionalTargetRequirements",
            },
            maxTriggersPerTurn: { descriptor: "maxTriggersPerTurn" },
            effects: EFFECTS,
            modes: MODES,
            resolve: RESOLVE,
            aiEffects: AI_EFFECTS,
        }
    ),
    "triggers/backupTrigger.ts": {
        factory: "backupTrigger",
        keywordExpander:
            "CR 702.165 — Backup N, built from the keyword and the abilities printed below it",
    },
    "triggers/becameAttachedTrigger.ts": row<BecameAttachedTriggerArgs>(
        "becameAttachedTrigger",
        ["became-attached"],
        { ...COMMON_EFFECTS_ONLY, hostType: { head: "hostType" } }
    ),
    "triggers/becameTargetTrigger.ts": row<BecameTargetTriggerArgs>(
        "becameTargetTrigger",
        ["became-target"],
        {
            ...COMMON_EFFECTS_ONLY,
            scope: { head: "scope" },
            by: { head: "by" },
            sourceKind: { head: "sourceKind" },
            maxTriggersPerTurn: { descriptor: "maxTriggersPerTurn" },
            oncePerEventBatch: { head: "oncePerEventBatch" },
        }
    ),
    "triggers/blockTrigger.ts": row<BlockTriggerArgs>(
        "blockTrigger",
        ["blocks", "becomes-blocked", "blocks-or-becomes-blocked"],
        {
            ...COMMON_EFFECTS_ONLY,
            // CR 509.3 — the verb IS the kind: blocks (CR 509.3a/b), becomes
            // blocked (CR 509.3c/d), or the one line over both.
            side: { derived: "the head kind: blocks, becomes-blocked or both" },
            scope: { head: "scope" },
            filter: { head: "filter" },
            perPair: { head: "perPair" },
            objectFilter: { head: "objectFilter" },
            oncePerEventBatch: { head: "oncePerEventBatch" },
        }
    ),
    "triggers/cardLeftGraveyardTrigger.ts": row<CardLeftGraveyardTriggerArgs>(
        "cardLeftGraveyardTrigger",
        ["card-left-graveyard"],
        {
            id: ID,
            oracleText: ORACLE,
            graveyard: { head: "graveyard" },
            cardTypes: { head: "cardTypes" },
            condition: NO_RECHECK,
            effects: EFFECTS,
        }
    ),
    "triggers/cardsExiledTrigger.ts": row<CardsExiledTriggerArgs>(
        "cardsExiledTrigger",
        ["cards-exiled"],
        {
            id: ID,
            oracleText: ORACLE,
            scope: { head: "scope" },
            fromZones: { head: "fromZones" },
            duringYourTurn: { head: "duringYourTurn" },
            maxTriggersPerTurn: { descriptor: "maxTriggersPerTurn" },
            condition: CONDITION,
            interveningIf: CONDITION,
            resolve: RESOLVE,
            effects: EFFECTS,
        }
    ),
    "triggers/cardsPutIntoLibraryTrigger.ts":
        row<CardsPutIntoLibraryTriggerArgs>(
            "cardsPutIntoLibraryTrigger",
            ["cards-put-into-library"],
            {
                id: ID,
                oracleText: ORACLE,
                scope: { head: "scope" },
                effects: EFFECTS,
            }
        ),
    "triggers/counterAddedTrigger.ts": row<CounterAddedTriggerArgs>(
        "counterAddedTrigger",
        ["counter-added", "counters-put"],
        {
            id: ID,
            oracleText: ORACLE,
            scope: { head: "scope" },
            counterType: { head: "counterType" },
            // CR 109.2 — counters-put fixes a creature filter.
            filter: { head: "filter" },
            condition: {
                head: "placedBy, crosses, placedByAbility, ANDed with the descriptor's condition",
            },
            interveningIf: CONDITION,
            resolve: RESOLVE,
            effects: EFFECTS,
        }
    ),
    "triggers/counterRemovedTrigger.ts": row<CounterRemovedTriggerArgs>(
        "counterRemovedTrigger",
        ["counter-removed"],
        {
            id: ID,
            oracleText: ORACLE,
            scope: { head: "scope" },
            counterType: { head: "counterType" },
            last: { head: "last" },
            zone: { descriptor: "zone" },
            condition: CONDITION,
            interveningIf: CONDITION,
            resolve: RESOLVE,
            effects: EFFECTS,
            aiEffects: AI_EFFECTS,
        }
    ),
    "triggers/damageDealtTrigger.ts": row<DamageDealtTriggerArgs>(
        "damageDealtTrigger",
        ["damage-dealt", "combat-damage-to-player"],
        {
            id: ID,
            oracleText: ORACLE,
            source: { head: "source" },
            sourceFilter: { head: "sourceFilter" },
            target: {
                head: "recipient + recipientFilter (damage-dealt); a player under combat-damage-to-player",
            },
            isCombat: { head: "combat" },
            oncePerEventBatch: { head: "oncePerEventBatch" },
            condition: CONDITION,
            interveningIf: CONDITION,
            effects: EFFECTS,
            resolve: RESOLVE,
            aiEffects: AI_EFFECTS,
            targetRequirement: TARGET,
            modes: MODES,
        }
    ),
    "triggers/damageTakenTrigger.ts": row<DamageTakenTriggerArgs>(
        "damageTakenTrigger",
        ["damage-taken"],
        {
            id: ID,
            oracleText: ORACLE,
            target: { head: "scope + filter / player" },
            sourceFilter: { head: "sourceFilter" },
            source: { head: "source" },
            isCombat: { head: "combat" },
            oncePerEventBatch: { head: "oncePerEventBatch" },
            condition: CONDITION,
            interveningIf: CONDITION,
            effects: EFFECTS,
            resolve: RESOLVE,
            aiEffects: AI_EFFECTS,
            targetRequirement: TARGET,
        }
    ),
    "triggers/diedTrigger.ts": row<DiedTriggerArgs>("diedTrigger", ["died"], {
        id: ID,
        oracleText: ORACLE,
        scope: { head: "scope" },
        filter: { head: "filter" },
        orSelf: { head: "orSelf" },
        oncePerEventBatch: { head: "oncePerEventBatch" },
        damagedBySourceThisTurn: { head: "damagedBySourceThisTurn" },
        maxTriggersPerTurn: { descriptor: "maxTriggersPerTurn" },
        targetRequirement: TARGET,
        condition: CONDITION,
        interveningIf: CONDITION,
        effects: EFFECTS,
        resolve: RESOLVE,
        aiEffects: AI_EFFECTS,
    }),
    "triggers/discardTrigger.ts": row<DiscardTriggerArgs>(
        "discardTrigger",
        ["card-discarded"],
        {
            id: ID,
            oracleText: ORACLE,
            scope: { head: "scope" },
            condition: CONDITION,
            interveningIf: CONDITION,
            resolve: RESOLVE,
            effects: EFFECTS,
            oncePerEventBatch: { head: "oncePerEventBatch" },
        }
    ),
    "triggers/doorUnlockedTrigger.ts": row<DoorUnlockedTriggerArgs>(
        "doorUnlockedTrigger",
        ["door-unlocked"],
        { ...COMMON_EFFECTS_ONLY, door: { head: "door" } }
    ),
    "triggers/drawTrigger.ts": row<DrawTriggerArgs>(
        "drawTrigger",
        ["card-drawn"],
        {
            id: ID,
            oracleText: ORACLE,
            scope: { head: "scope" },
            exceptTurnBasedDraw: { head: "exceptTurnBasedDraw" },
            targetRequirement: TARGET,
            condition: {
                head: "nthDrawThisTurn, ANDed with the descriptor's condition",
            },
            interveningIf: CONDITION,
            resolve: RESOLVE,
            effects: EFFECTS,
        }
    ),
    "triggers/enteredTrigger.ts": row<EnteredTriggerArgs>(
        "enteredTrigger",
        ["entered"],
        {
            id: ID,
            oracleText: ORACLE,
            scope: { head: "scope" },
            zone: { descriptor: "zone" },
            filter: { head: "filter" },
            orSelf: { head: "orSelf" },
            played: { head: "played" },
            fromGraveyard: { head: "fromGraveyard" },
            targetRequirement: TARGET,
            additionalTargetRequirements: {
                descriptor: "additionalTargetRequirements",
            },
            condition: CONDITION,
            conditionOnSelf: {
                derived:
                    "CR 400.7d — the descriptor's condition when the source alone decides it",
            },
            interveningIf: CONDITION,
            resolve: RESOLVE,
            effects: EFFECTS,
            modes: { descriptor: "modes" },
            oncePerEventBatch: { head: "oncePerEventBatch" },
            maxTriggersPerTurn: { descriptor: "maxTriggersPerTurn" },
            resolvesIfTargetsIllegal: {
                descriptor: "resolvesIfTargetsIllegal",
            },
            aiEffects: AI_EFFECTS,
        }
    ),
    "triggers/entersOrAttacksTrigger.ts": row<EntersOrAttacksTriggerArgs>(
        "entersOrAttacksTrigger",
        ["enters-or-attacks"],
        { ...COMMON_EFFECTS_ONLY, modes: MODES }
    ),
    "triggers/entersOrLeavesTrigger.ts": row<EntersOrLeavesTriggerArgs>(
        "entersOrLeavesTrigger",
        ["enters-or-leaves", "enters-or-sacrificed"],
        {
            ...COMMON_EFFECTS_ONLY,
            condition: {
                derived:
                    "the enters-or-sacrificed kind's sacrifice gate, ANDed with the descriptor's condition",
            },
        }
    ),
    "triggers/entersOrUpkeepTrigger.ts": row<EntersOrUpkeepTriggerArgs>(
        "entersOrUpkeepTrigger",
        ["enters-or-upkeep"],
        COMMON_EFFECTS_ONLY
    ),
    "triggers/exertedTrigger.ts": row<ExertedTriggerArgs>(
        "exertedTrigger",
        ["exerted"],
        {
            id: ID,
            oracleText: ORACLE,
            scope: { head: "scope" },
            filter: { head: "filter" },
            targetRequirement: TARGET,
            condition: CONDITION,
            interveningIf: CONDITION,
            effects: EFFECTS,
            resolve: RESOLVE,
        }
    ),
    "triggers/expendTrigger.ts": row<ExpendTriggerArgs>(
        "expendTrigger",
        ["expend"],
        {
            id: ID,
            oracleText: ORACLE,
            amount: { head: "amount" },
            effects: EFFECTS,
            targetRequirement: TARGET,
            condition: CONDITION,
            interveningIf: CONDITION,
        }
    ),
    "triggers/foragedTrigger.ts": row<ForagedTriggerArgs>(
        "foragedTrigger",
        ["foraged"],
        { id: ID, oracleText: ORACLE, effects: EFFECTS }
    ),
    "triggers/crimeCommittedTrigger.ts": row<CrimeCommittedTriggerArgs>(
        "crimeCommittedTrigger",
        ["crime-committed"],
        {
            id: ID,
            oracleText: ORACLE,
            effects: EFFECTS,
            targetRequirement: TARGET,
            condition: CONDITION,
            interveningIf: CONDITION,
            maxTriggersPerTurn: { descriptor: "maxTriggersPerTurn" },
        }
    ),
    // No head reads "whenever a player chooses one or more targets" yet: the
    // factory is the engine half, built by hand until a grammar rule emits it.
    "triggers/targetsChosenTrigger.ts": row<TargetsChosenTriggerArgs>(
        "targetsChosenTrigger",
        [],
        {
            id: ID,
            oracleText: ORACLE,
            effects: EFFECTS,
            condition: CONDITION,
        }
    ),
    "triggers/giftGivenTrigger.ts": row<GiftGivenTriggerArgs>(
        "giftGivenTrigger",
        ["gift-given"],
        {
            id: ID,
            oracleText: ORACLE,
            scope: { head: "scope" },
            effects: EFFECTS,
        }
    ),
    "triggers/graveyardEntryTrigger.ts": row<GraveyardEntryTriggerArgs>(
        "graveyardEntryTrigger",
        ["graveyard-entry"],
        {
            ...COMMON_EFFECTS_ONLY,
            graveyard: { head: "graveyard" },
            excludeSelf: { head: "excludeSelf" },
            colors: { head: "colors" },
            cardTypes: { head: "cardTypes" },
            oncePerEventBatch: { head: "oncePerEventBatch" },
        }
    ),
    "triggers/selfGraveyardEntryTrigger.ts": row<SelfGraveyardEntryTriggerArgs>(
        "selfGraveyardEntryTrigger",
        ["graveyard-entry"],
        { ...COMMON_EFFECTS_ONLY },
        { scope: "self" }
    ),
    // CR 207.2c — Landfall is an entered head of scope `yours` over a Land
    // filter; the factory is that head pre-applied.
    "triggers/landfallTrigger.ts": row<LandfallTriggerArgs>(
        "landfallTrigger",
        ["entered"],
        {
            id: ID,
            oracleText: ORACLE,
            condition: CONDITION,
            interveningIf: CONDITION,
            effects: EFFECTS,
            resolve: RESOLVE,
        }
    ),
    "triggers/leftTrigger.ts": row<LeftTriggerArgs>(
        "leftTrigger",
        ["left", "sacrificed", "left-to-graveyard"],
        {
            id: ID,
            oracleText: ORACLE,
            scope: { head: "scope" },
            toZone: { head: "toZone" },
            filter: { head: "filter" },
            oncePerEventBatch: { head: "oncePerEventBatch" },
            destroyedBy: { head: "destroyedBy" },
            targetRequirement: TARGET,
            condition: {
                head: "sacrificed's sacrifice gate, left-to-graveyard's ownedBy / causedBy, ANDed with the descriptor's condition",
            },
            interveningIf: CONDITION,
            effects: EFFECTS,
            resolve: RESOLVE,
            aiEffects: AI_EFFECTS,
        }
    ),
    "triggers/librarySearchedTrigger.ts": row<LibrarySearchedTriggerArgs>(
        "librarySearchedTrigger",
        ["library-searched"],
        {
            id: ID,
            oracleText: ORACLE,
            scope: { head: "scope" },
            condition: CONDITION,
            interveningIf: CONDITION,
            resolve: RESOLVE,
            effects: EFFECTS,
        }
    ),
    "triggers/libraryToGraveyardTrigger.ts": row<LibraryToGraveyardTriggerArgs>(
        "libraryToGraveyardTrigger",
        ["library-to-graveyard"],
        COMMON_EFFECTS_ONLY
    ),
    "triggers/lifeChangedTrigger.ts": row<LifeChangedTriggerArgs>(
        "lifeChangedTrigger",
        ["life-gained", "life-gained-or-lost"],
        {
            id: ID,
            oracleText: ORACLE,
            directions: { derived: "the kind: gained, or gained and lost" },
            scope: { head: "scope" },
            duringYourTurn: { head: "duringYourTurn" },
            effects: EFFECTS,
            targetRequirement: TARGET,
            condition: CONDITION,
            interveningIf: CONDITION,
            maxTriggersPerTurn: { descriptor: "maxTriggersPerTurn" },
        }
    ),
    "triggers/lifeLostTrigger.ts": row<LifeLostTriggerArgs>(
        "lifeLostTrigger",
        ["life-lost"],
        {
            id: ID,
            oracleText: ORACLE,
            scope: { head: "scope" },
            condition: CONDITION,
            interveningIf: CONDITION,
            resolve: RESOLVE,
            effects: EFFECTS,
        }
    ),
    "triggers/phaseTrigger.ts": row<PhaseTriggerArgs>(
        "phaseTrigger",
        ["phase"],
        {
            id: ID,
            oracleText: ORACLE,
            phase: { head: "phase" },
            phases: { head: "phases" },
            zone: { descriptor: "zone" },
            targetRequirement: TARGET,
            additionalTargetRequirements: {
                descriptor: "additionalTargetRequirements",
            },
            maxTriggersPerTurn: { descriptor: "maxTriggersPerTurn" },
            scope: { head: "scope" },
            condition: CONDITION,
            interveningIf: CONDITION,
            sourceTapCondition: {
                exception:
                    "restates an `interveningIf` for non-engine readers; ADR 0182 §8 derives or retires it, never a head field",
            },
            resolve: RESOLVE,
            resolveSteps: RESOLVE,
            effects: EFFECTS,
            aiEffects: AI_EFFECTS,
        }
    ),
    "triggers/cardMilledTrigger.ts": row<CardMilledTriggerArgs>(
        "cardMilledTrigger",
        ["card-milled"],
        {
            id: ID,
            oracleText: ORACLE,
            scope: { head: "scope" },
            filter: { head: "filter" },
            oncePerEventBatch: { head: "oncePerEventBatch" },
            zone: { descriptor: "zone" },
            condition: CONDITION,
            interveningIf: CONDITION,
            effects: EFFECTS,
        }
    ),
    "triggers/spellKickedTrigger.ts": row<SpellKickedTriggerArgs>(
        "spellKickedTrigger",
        ["spell-kicked"],
        {
            id: ID,
            oracleText: ORACLE,
            scope: { head: "scope" },
            filter: { head: "filter" },
            effects: EFFECTS,
        }
    ),
    "triggers/spellCastTrigger.ts": row<SpellCastTriggerArgs>(
        "spellCastTrigger",
        ["spell-cast"],
        {
            id: ID,
            oracleText: ORACLE,
            scope: { head: "scope" },
            alsoOnCopy: { head: "alsoOnCopy" },
            filter: { head: "filter" },
            targetRequirement: TARGET,
            condition: {
                head: "nthSpellThisTurn / duringTurnOf / castFromZone / manaValueEqualsSourceCounters, ANDed with the descriptor's condition",
            },
            conditionOnSelf: {
                derived:
                    "CR 702.33d — the descriptor's condition when the spell alone decides it",
            },
            interveningIf: CONDITION,
            maxTriggersPerTurn: { descriptor: "maxTriggersPerTurn" },
            resolve: RESOLVE,
            effects: EFFECTS,
            aiEffects: AI_EFFECTS,
        }
    ),
    "triggers/sacrificeSelfWhenTrigger.ts": row<SacrificeSelfWhenArgs>(
        "sacrificeSelfWhen",
        ["state"],
        {
            id: ID,
            oracleText: ORACLE,
            // CR 603.8 — the descriptor's condition under a state head; the
            // body is the lone `sacrifice` of `$source`, the descriptor's
            // `effects`.
            condition: CONDITION,
        }
    ),
    "triggers/stateTrigger.ts": row<StateTriggerArgs>(
        "stateTrigger",
        ["power-reached", "state"],
        {
            id: ID,
            oracleText: ORACLE,
            // CR 603.8 — the state: power-reached's `atLeast`, or the
            // descriptor's condition under a state head.
            condition: CONDITION,
            resolve: RESOLVE,
            effects: EFFECTS,
        }
    ),
    "triggers/tappedTrigger.ts": row<TappedTriggerArgs>(
        "tappedTrigger",
        ["tapped", "tapped-for-mana"],
        {
            id: ID,
            oracleText: ORACLE,
            scope: { head: "scope" },
            filter: { head: "filter" },
            forMana: { derived: "the kind: tapped-for-mana" },
            manaAbility: {
                derived:
                    "CR 605.1b — a tapped-for-mana body of lone addMana Ops",
            },
            manaBonusForPotential: {
                derived:
                    "CR 605.4 — the fixed mana a host tapped-for-mana body adds",
            },
            targetRequirement: TARGET,
            condition: CONDITION,
            interveningIf: CONDITION,
            effects: EFFECTS,
            modes: MODES,
            resolve: RESOLVE,
            aiEffects: AI_EFFECTS,
        }
    ),
    "triggers/tokenCreatedTrigger.ts": row<TokenCreatedTriggerArgs>(
        "tokenCreatedTrigger",
        ["tokens-created"],
        {
            id: ID,
            oracleText: ORACLE,
            scope: { head: "scope" },
            filter: { head: "filter" },
            condition: CONDITION,
            interveningIf: CONDITION,
            resolve: RESOLVE,
            effects: EFFECTS,
        }
    ),
    "triggers/transformsTrigger.ts": row<TransformsTriggerArgs>(
        "transformsTrigger",
        ["transforms"],
        COMMON_EFFECTS_ONLY
    ),
    "triggers/turnedFaceUpTrigger.ts": row<TurnedFaceUpTriggerArgs>(
        "turnedFaceUpTrigger",
        ["turned-face-up"],
        COMMON_EFFECTS_ONLY
    ),
    "triggers/becameMonstrousTrigger.ts": row<BecameMonstrousTriggerArgs>(
        "becameMonstrousTrigger",
        ["became-monstrous"],
        {
            id: ID,
            oracleText: ORACLE,
            scope: { head: "scope" },
            condition: CONDITION,
            interveningIf: CONDITION,
            targetRequirement: TARGET,
            effects: EFFECTS,
        }
    ),
    // CR 603.2 — "enters or dies": no event of its own; each half is built by
    // the factory its own kind routes to, then merged into one ability.
    "triggers/unionTrigger.ts": row<UnionTriggerArgs>(
        "unionTrigger",
        ["union"],
        {
            parts: {
                head: "heads — each half expanded through the factory its own kind names",
            },
        }
    ),
    "triggers/untapTrigger.ts": row<UntappedTriggerArgs>(
        "untapTrigger",
        ["untapped"],
        {
            id: ID,
            oracleText: ORACLE,
            scope: { head: "scope" },
            filter: { head: "filter" },
            condition: CONDITION,
            interveningIf: CONDITION,
            effects: EFFECTS,
            resolve: RESOLVE,
        }
    ),
    "cycling.ts": row<Parameters<typeof cycledTrigger>[0]>(
        "cycledTrigger",
        ["cycled"],
        {
            id: ID,
            oracleText: ORACLE,
            effects: EFFECTS,
            resolve: RESOLVE,
            targetRequirement: TARGET,
        }
    ),
    "equipment.ts#livingWeapon": {
        factory: "livingWeapon",
        keywordExpander:
            "CR 702.92a — Living weapon, built by expandEquipmentAttachTokens from the bare `living weapon` keyword",
    },
    // CR 700.4 / 603.4 — the DSK Enduring cycle's "when this dies, if it was a
    // creature, return it ... as an enchantment": `diedTrigger` with scope
    // `self`, an intervening-if over the death event's last-known types
    // (CR 603.10) and the type-line-setting `moveZone` body, all fixed by the
    // factory. The `died` head has no place for the "was a creature" check, so
    // the one argument left is the card name, spelled into the oracle text.
    "enduringReturn.ts": row<EnduringReturnArgs>(
        "enduringReturnTrigger",
        ["died"],
        {
            id: ID,
            cardName: {
                exception:
                    "the card's printed name, spelled into the oracle text (ADR 0004); the factory also fixes scope `self`, the CR 603.4 \"if it was a creature\" intervening-if over the death event's last-known types and the entersAs-Enchantment body, none of which a `died` head field says: the batch writes the descriptor by hand",
            },
        }
    ),
    "upkeepDiscardOrElse.ts": row<UpkeepDiscardOrElseArgs>(
        "upkeepDiscardOrElseTrigger",
        ["phase"],
        {
            id: ID,
            oracleText: ORACLE,
            prompt: FOLDED_INTO_BODY,
            onDecline: ON_DECLINE_CLOSURE,
            declineAiEffects: AI_EFFECTS,
        },
        YOUR_UPKEEP
    ),
    "equipment.ts#forMirrodin": {
        factory: "forMirrodin",
        keywordExpander:
            "CR 702.163a — For Mirrodin!, built by expandEquipmentAttachTokens from the bare `for mirrodin!` keyword",
    },
    "equipment.ts#jobSelect": {
        factory: "jobSelect",
        keywordExpander:
            "CR 702.182a — Job select, built by expandEquipmentAttachTokens from the bare `job select` keyword",
    },
    "classLevels.ts": row<Parameters<typeof classLevelGainedTrigger>[0]>(
        "classLevelGainedTrigger",
        ["class-level-gained"],
        {
            level: { head: "level" },
            id: ID,
            oracleText: ORACLE,
            targetRequirement: TARGET,
            effects: EFFECTS,
        }
    ),
};
