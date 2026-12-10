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
import type { AttackerBlockedTriggerArgs } from "./abilities/triggers/attackerBlockedTrigger";
import type { AttackerUnblockedTriggerArgs } from "./abilities/triggers/attackerUnblockedTrigger";
import type { AttacksOrBlocksTriggerArgs } from "./abilities/triggers/attacksOrBlocksTrigger";
import type { AttacksTriggerArgs } from "./abilities/triggers/attacksTrigger";
import type { BecameAttachedTriggerArgs } from "./abilities/triggers/becameAttachedTrigger";
import type { BecameTargetTriggerArgs } from "./abilities/triggers/becameTargetTrigger";
import type { BlocksTriggerArgs } from "./abilities/triggers/blocksTrigger";
import type { CardLeftGraveyardTriggerArgs } from "./abilities/triggers/cardLeftGraveyardTrigger";
import type { CardsExiledTriggerArgs } from "./abilities/triggers/cardsExiledTrigger";
import type { CardsPutIntoLibraryTriggerArgs } from "./abilities/triggers/cardsPutIntoLibraryTrigger";
import type { CombatPairKillArgs } from "./abilities/triggers/combatPairKillTrigger";
import type { CounterAddedTriggerArgs } from "./abilities/triggers/counterAddedTrigger";
import type { DamageDealtTriggerArgs } from "./abilities/triggers/damageDealtTrigger";
import type { DamageTakenTriggerArgs } from "./abilities/triggers/damageTakenTrigger";
import type { DiedTriggerArgs } from "./abilities/triggers/diedTrigger";
import type { DiscardTriggerArgs } from "./abilities/triggers/discardTrigger";
import type { DrawTriggerArgs } from "./abilities/triggers/drawTrigger";
import type { EnteredTriggerArgs } from "./abilities/triggers/enteredTrigger";
import type { EntersOrAttacksTriggerArgs } from "./abilities/triggers/entersOrAttacksTrigger";
import type { EntersOrLeavesTriggerArgs } from "./abilities/triggers/entersOrLeavesTrigger";
import type { EntersOrUpkeepTriggerArgs } from "./abilities/triggers/entersOrUpkeepTrigger";
import type { ExpendTriggerArgs } from "./abilities/triggers/expendTrigger";
import type { ForagedTriggerArgs } from "./abilities/triggers/foragedTrigger";
import type { GiftGivenTriggerArgs } from "./abilities/triggers/giftGivenTrigger";
import type { GraveyardEntryTriggerArgs } from "./abilities/triggers/graveyardEntryTrigger";
import type { LandfallTriggerArgs } from "./abilities/triggers/landfallTrigger";
import type { LeftTriggerArgs } from "./abilities/triggers/leftTrigger";
import type { LibrarySearchedTriggerArgs } from "./abilities/triggers/librarySearchedTrigger";
import type { LibraryToGraveyardTriggerArgs } from "./abilities/triggers/libraryToGraveyardTrigger";
import type { LifeChangedTriggerArgs } from "./abilities/triggers/lifeChangedTrigger";
import type { LifeLostTriggerArgs } from "./abilities/triggers/lifeLostTrigger";
import type { PhaseTriggerArgs } from "./abilities/triggers/phaseTrigger";
import type { SpellCastTriggerArgs } from "./abilities/triggers/spellCastTrigger";
import type { StateTriggerArgs } from "./abilities/triggers/stateTrigger";
import type { TappedTriggerArgs } from "./abilities/triggers/tappedTrigger";
import type { TokenCreatedTriggerArgs } from "./abilities/triggers/tokenCreatedTrigger";
import type { TransformsTriggerArgs } from "./abilities/triggers/transformsTrigger";
import type { TurnedFaceUpTriggerArgs } from "./abilities/triggers/turnedFaceUpTrigger";
import type { UntappedTriggerArgs } from "./abilities/triggers/untapTrigger";
import type { cycledTrigger } from "./abilities/cycling";
import type { classLevelGainedTrigger } from "./abilities/classLevels";
import type { TriggerDescriptor, TriggerHead } from "./compiledTriggers";

/** The issue that owes a head kind to the factories that have none yet, and
 *  the arguments a kind does not carry yet (ADR 0182 §3, second widening). */
export const HEAD_VOCABULARY_REMAINDER_ISSUE = 12244;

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
}

/** A keyword expander that builds its ability from the keyword's parameter:
 *  the keyword is its authored form, not a head. */
export interface KeywordExpanderRow {
    readonly factory: string;
    readonly keywordExpander: string;
}

export type TriggerFactoryRow = FactoryRow<unknown> | KeywordExpanderRow;

const PENDING = `no place yet — issue #${HEAD_VOCABULARY_REMAINDER_ISSUE}`;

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
const MODES_ENTERED_ONLY = {
    exception: `CR 700.2b — the descriptor's \`modes\` reach entered heads only; ${PENDING}`,
} as const;

function row<A>(
    factory: string,
    kinds: readonly TriggerHead["kind"][],
    args: ArgsOf<A>
): FactoryRow<A> {
    return { factory, kinds, args };
}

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
 * Keyed by the factory module's path under `convex/cards/abilities/`. Every
 * module of `abilities/triggers/` but `shared.ts` has a row.
 */
export const TRIGGER_FACTORY_TABLE: Readonly<
    Record<string, TriggerFactoryRow>
> = {
    "triggers/abilityActivatedTrigger.ts": row<AbilityActivatedTriggerArgs>(
        "abilityActivatedTrigger",
        ["loyalty-ability-activated"],
        {
            id: ID,
            oracleText: ORACLE,
            scope: {
                derived:
                    "yours — CR 606.3, a loyalty ability's activator controls it",
            },
            filter: { exception: PENDING },
            loyaltyAbility: { derived: "true, the kind" },
            condition: CONDITION,
            interveningIf: CONDITION,
            effects: EFFECTS,
            targetRequirement: TARGET,
            resolve: RESOLVE,
        }
    ),
    "triggers/attackerBlockedTrigger.ts": row<AttackerBlockedTriggerArgs>(
        "attackerBlockedTrigger",
        ["becomes-blocked"],
        COMMON_EFFECTS_ONLY
    ),
    "triggers/attackerUnblockedTrigger.ts": row<AttackerUnblockedTriggerArgs>(
        "attackerUnblockedTrigger",
        ["attacks-unblocked"],
        COMMON_EFFECTS_ONLY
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
            perAttacker: {
                derived:
                    "CR 508.3a — on for every scope but self, off under the head's oncePerEventBatch (CR 508.3d)",
            },
            condition: {
                head: "whileSaddled / alone / withCounter / whileYouControl, ANDed with the descriptor's condition",
            },
            interveningIf: CONDITION,
            targetRequirement: TARGET,
            maxTriggersPerTurn: { descriptor: "maxTriggersPerTurn" },
            effects: EFFECTS,
            modes: MODES_ENTERED_ONLY,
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
            maxTriggersPerTurn: { descriptor: "maxTriggersPerTurn" },
        }
    ),
    "triggers/blocksTrigger.ts": row<BlocksTriggerArgs>(
        "blocksTrigger",
        ["blocks"],
        COMMON_EFFECTS_ONLY
    ),
    "triggers/cardLeftGraveyardTrigger.ts": row<CardLeftGraveyardTriggerArgs>(
        "cardLeftGraveyardTrigger",
        [],
        {
            id: ID,
            oracleText: ORACLE,
            graveyard: { exception: PENDING },
            cardTypes: { exception: PENDING },
            condition: CONDITION,
            effects: EFFECTS,
        }
    ),
    "triggers/cardsExiledTrigger.ts": row<CardsExiledTriggerArgs>(
        "cardsExiledTrigger",
        [],
        {
            id: ID,
            oracleText: ORACLE,
            scope: { exception: PENDING },
            fromZones: { exception: PENDING },
            condition: CONDITION,
            interveningIf: CONDITION,
            resolve: RESOLVE,
            effects: EFFECTS,
        }
    ),
    "triggers/cardsPutIntoLibraryTrigger.ts":
        row<CardsPutIntoLibraryTriggerArgs>("cardsPutIntoLibraryTrigger", [], {
            id: ID,
            oracleText: ORACLE,
            scope: { exception: PENDING },
            effects: EFFECTS,
        }),
    "triggers/combatPairKillTrigger.ts": row<CombatPairKillArgs>(
        "combatPairKill",
        [],
        {
            triggerId: ID,
            delayedTriggerId: { exception: PENDING },
            cardId: { exception: PENDING },
            oracleText: ORACLE,
            delayedOracleText: { exception: PENDING },
            combatant: { exception: PENDING },
            opponentFilter: { exception: PENDING },
            onDestroyed: { exception: PENDING },
        }
    ),
    "triggers/counterAddedTrigger.ts": row<CounterAddedTriggerArgs>(
        "counterAddedTrigger",
        ["counters-put"],
        {
            id: ID,
            oracleText: ORACLE,
            scope: { head: "scope" },
            counterType: { head: "counterType" },
            filter: {
                exception: `CR 109.2 — fixed to a creature by the counters-put kind; ${PENDING}`,
            },
            condition: {
                head: "placedBy, ANDed with the descriptor's condition",
            },
            interveningIf: CONDITION,
            resolve: RESOLVE,
            effects: EFFECTS,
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
                exception: `\`recipient\` names the any / opponent / player / creature shapes; a permanent filter or player-or-planeswalker has ${PENDING}`,
            },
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
        oncePerEventBatch: { head: "oncePerEventBatch" },
        targetRequirement: TARGET,
        condition: CONDITION,
        interveningIf: CONDITION,
        effects: EFFECTS,
        resolve: RESOLVE,
        aiEffects: AI_EFFECTS,
    }),
    "triggers/discardTrigger.ts": row<DiscardTriggerArgs>(
        "discardTrigger",
        [],
        {
            id: ID,
            oracleText: ORACLE,
            scope: { exception: PENDING },
            condition: CONDITION,
            interveningIf: CONDITION,
            resolve: RESOLVE,
            oncePerEventBatch: { exception: PENDING },
        }
    ),
    "triggers/drawTrigger.ts": row<DrawTriggerArgs>("drawTrigger", [], {
        id: ID,
        oracleText: ORACLE,
        scope: { exception: PENDING },
        condition: CONDITION,
        interveningIf: CONDITION,
        resolve: RESOLVE,
        effects: EFFECTS,
    }),
    "triggers/enteredTrigger.ts": row<EnteredTriggerArgs>(
        "enteredTrigger",
        ["entered"],
        {
            id: ID,
            oracleText: ORACLE,
            scope: { head: "scope" },
            zone: { descriptor: "zone" },
            filter: { head: "filter" },
            targetRequirement: TARGET,
            additionalTargetRequirements: {
                exception: `CR 603.3d — a descriptor announces one target requirement; ${PENDING}`,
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
        COMMON_EFFECTS_ONLY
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
        }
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
        [],
        {
            id: ID,
            oracleText: ORACLE,
            scope: { exception: PENDING },
            condition: CONDITION,
            interveningIf: CONDITION,
            resolve: RESOLVE,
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
    "triggers/rampageTrigger.ts": {
        factory: "rampageTrigger",
        keywordExpander: "CR 702.23 — Rampage N, built from the keyword's N",
    },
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
                head: "nthSpellThisTurn, ANDed with the descriptor's condition",
            },
            conditionOnSelf: {
                derived:
                    "CR 702.33d — the descriptor's condition when the spell alone decides it",
            },
            interveningIf: CONDITION,
            resolve: RESOLVE,
            effects: EFFECTS,
            aiEffects: AI_EFFECTS,
        }
    ),
    "triggers/stateTrigger.ts": row<StateTriggerArgs>(
        "stateTrigger",
        ["power-reached"],
        {
            id: ID,
            oracleText: ORACLE,
            condition: {
                exception: `CR 603.8 — the power-reached kind's atLeast is one state; any other state has ${PENDING}`,
            },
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
            condition: CONDITION,
            interveningIf: CONDITION,
            effects: EFFECTS,
            modes: MODES_ENTERED_ONLY,
            resolve: RESOLVE,
            aiEffects: AI_EFFECTS,
        }
    ),
    "triggers/tokenCreatedTrigger.ts": row<TokenCreatedTriggerArgs>(
        "tokenCreatedTrigger",
        [],
        {
            id: ID,
            oracleText: ORACLE,
            scope: { exception: PENDING },
            filter: { exception: PENDING },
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
    "triggers/untapTrigger.ts": row<UntappedTriggerArgs>("untapTrigger", [], {
        id: ID,
        oracleText: ORACLE,
        scope: { exception: PENDING },
        filter: { exception: PENDING },
        condition: CONDITION,
        interveningIf: CONDITION,
        effects: EFFECTS,
        resolve: RESOLVE,
    }),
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
