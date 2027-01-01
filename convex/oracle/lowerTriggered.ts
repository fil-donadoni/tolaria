/**
 * Lowering: triggered-ability IR → `TriggerDescriptor` (CR 113.3c,
 * ADR 0045 / ADR 0105).
 *
 * The output is a JSON-pure DESCRIPTOR, not a `TriggeredAbility`: that
 * interface's `matches` is a required closure and the compiler emits JSON only
 * (see `cards/compiledTriggers.ts` for the full argument). The descriptor is
 * rebuilt into the real ability at the registry seam, through the same
 * factories a hand-written card calls.
 *
 * Target slots are allocated by the SAME walk the activated site uses
 * (`lowerEffects.ts`), so a trigger's `{ target: 0 }` and the requirement that
 * declares it are assigned once, in sentence order — and the one-target
 * ceiling grammar v0 imposes is the shared one, not a second copy that could
 * drift.
 */

import type { PermanentFilter } from "../cards/filters";
import { namesHost } from "./grammar/shared/effectClause";
import { TARGET_GROUP_HEADS } from "../cards/compiledTriggers";
import type {
    TriggerCondition,
    TriggerHead,
    ControlsSubject,
    TriggerDescriptor,
} from "../cards/compiledTriggers";
import type {
    EffectObjectSelector,
    EffectOp,
    KickerCost,
    TargetRequirement,
} from "../cards/types";
import {
    conditionNamesSource,
    type ControlsSubjectIR,
    type TriggerConditionIR,
} from "./grammar/shared/condition";
import type { EffectSentenceIR } from "./grammar/shared/effectClause";
import {
    headPronounReferent,
    type TriggerHeadIR,
} from "./grammar/shared/triggerHead";
import type { SubjectFilterIR } from "./grammar/shared/triggerSubject";
import {
    declareTargets,
    kickedValue,
    laterAntecedents,
    lowerSentence,
    SentenceWalk,
    type SiteAntecedents,
    TargetSlots,
    type FirstAnother,
    type SiteOptions,
} from "./lowerEffects";

import { registerTriggeredAbilityLowerer } from "./triggeredAbilityLowering";

export type LowerTriggerResult =
    | { readonly ok: true; readonly ability: TriggerDescriptor }
    | { readonly ok: false; readonly reason: string };

/** CR 603.6a — the entering permanent's type narrowing, when the head has one. */
const CREATURE_FILTER: PermanentFilter = { types: ["Creature"] };

/** CR 500.1 — the steps of a turn that come before its end step. */
const OWN_TURN_STEPS_BEFORE_END: ReadonlySet<string> = new Set([
    "UPKEEP",
    "DRAW",
    "PRECOMBAT_MAIN",
    "BEGINNING_OF_COMBAT",
    "DECLARE_ATTACKERS",
    "DECLARE_BLOCKERS",
    "COMBAT_DAMAGE",
    "END_OF_COMBAT",
    "POSTCOMBAT_MAIN",
]);

/**
 * ADR 0182 — the shared trigger subject's narrowings as the engine's
 * `PermanentFilter` (`triggerSubject.ts` names its fields after it).
 */
function subjectFilter(filter: SubjectFilterIR): PermanentFilter {
    // CR 122.1 — `hasCounter` is no `PermanentFilter` field: it lowers to the
    // descriptor's condition (`counterNarrowing`).
    const {
        types,
        subtypes,
        colors,
        excludeColors,
        hasCounter: _lowered,
        ...scalars
    } = filter;
    return {
        ...(types !== undefined ? { types: [...types] } : {}),
        ...(subtypes !== undefined ? { subtypes: [...subtypes] } : {}),
        ...(colors !== undefined ? { colors: [...colors] } : {}),
        ...(excludeColors !== undefined
            ? { excludeColors: [...excludeColors] }
            : {}),
        ...scalars,
    };
}

/** "A land", narrowed by nothing else. */
function isPlainLand(filter: PermanentFilter): boolean {
    return filter.types === "Land" && Object.keys(filter).length === 1;
}

/** CR 122.1 + CR 603.10a — "a creature with a +1/+1 counter on it dies": the
 *  narrowing the head's subject printed, on any half of the head. */
function counterNarrowing(
    head: TriggerHeadIR
): { readonly type?: string } | undefined {
    for (const half of headHalves(head))
        if ("filter" in half && half.filter !== undefined) {
            const { hasCounter } = half.filter as SubjectFilterIR;
            if (hasCounter !== undefined) return hasCounter;
        }
    return undefined;
}

/** The head with a filter its counter narrowing alone made non-empty
 *  dropped: the narrowing lives in the condition. */
function withoutEmptyFilter<T extends TriggerDescriptor["head"]>(head: T): T {
    if (!("filter" in head) || head.filter === undefined) return head;
    if (Object.keys(head.filter).length > 0) return head;
    const { filter: _empty, ...rest } = head;
    return rest as T;
}

type DamageTakenGroupIR = Extract<
    TriggerHeadIR,
    {
        readonly kind: "damage-taken";
        readonly scope: "any" | "yours" | "opponents";
    }
>;

function isDamageTakenGroup(
    head: Extract<TriggerHeadIR, { readonly kind: "damage-taken" }>
): head is DamageTakenGroupIR {
    return (
        head.scope === "any" ||
        head.scope === "yours" ||
        head.scope === "opponents"
    );
}

/** CR 109.4 + CR 603.10 — a permanent group as the damage recipient: the
 *  group's controller relation rides the recipient filter, matched against
 *  the event's snapshot of the recipient. */
function damageTakenGroup(
    head: DamageTakenGroupIR,
    combat: { readonly combat?: boolean }
): Extract<TriggerDescriptor["head"], { readonly kind: "damage-taken" }> {
    const filter: PermanentFilter = {
        ...subjectFilter(head.filter ?? {}),
        ...(head.scope === "yours"
            ? { controllerRelation: "you" as const }
            : head.scope === "opponents"
              ? { controllerRelation: "opponents" as const }
              : {}),
    };
    return {
        kind: "damage-taken",
        scope: "permanent",
        ...(Object.keys(filter).length > 0 ? { filter } : {}),
        ...combat,
    };
}

/** CR 508.3a — an attack head's attacker type line, tested per declared
 *  attacker (or, batched, on any of them). */
function attackerFilter(head: Extract<TriggerHeadIR, { kind: "attacks" }>): {
    filter?: PermanentFilter;
} {
    return head.filter !== undefined
        ? { filter: subjectFilter(head.filter) }
        : {};
}

/**
 * CR 603.2c — a "one or more" head fires once per event batch: the compiled
 * head's `oncePerEventBatch`, omitted (never `false`) on every other head.
 */
function batched(head: { readonly oneOrMore?: true }): {
    readonly oncePerEventBatch?: true;
} {
    return head.oneOrMore === true ? { oncePerEventBatch: true } : {};
}

/**
 * CR 201.5 + CR 702.1d — "this creature or another creature you control with
 * flying", "… with toughness greater than its power" (CR 208.1): the
 * narrowing is the OTHER creatures' alone, so the source's own event is exempt from the filter (the engine head's `orSelf`). A type-line
 * narrowing needs no exemption — the lowering refuses a source whose printed
 * type line lacks it (`lower.ts`, `selfOrAnotherRefusal`) — so its heads keep
 * the plain filter they have always compiled to.
 */
function sourceExempt(head: {
    readonly orSelf?: true;
    readonly filter?: SubjectFilterIR;
}): { readonly orSelf?: true } {
    return head.orSelf === true &&
        (head.filter?.requireAbility !== undefined ||
            head.filter?.toughnessGreaterThanPower !== undefined)
        ? { orSelf: true }
        : {};
}

/** CR 109.5 + CR 102.2 — the drawer a draw head names, as the engine's
 *  `DrawTriggerScope` (relative to the ability's controller). */
const DRAW_SCOPES = {
    you: "your",
    opponents: "opponents",
    any: "each",
} as const;

/** Head IR → the engine-side head descriptor. */
function lowerHead(head: TriggerHeadIR): TriggerHead {
    switch (head.kind) {
        // CR 603.2 — one head over both halves, each lowered as its own.
        case "union":
            return {
                kind: "union",
                heads: [lowerHead(head.heads[0]), lowerHead(head.heads[1])],
            };
        case "enters":
            // ADR 0182 — a head read through the shared trigger subject
            // carries its whole filter.
            if (head.filter !== undefined)
                return {
                    kind: "entered",
                    scope: head.scope,
                    filter: subjectFilter(head.filter),
                    ...sourceExempt(head),
                    ...batched(head),
                };
            return head.creaturesOnly
                ? {
                      kind: "entered",
                      scope: head.scope,
                      filter: {
                          ...CREATURE_FILTER,
                          // CR 111.1 — "nontoken" rides the same filter.
                          ...(head.nontoken === true ? { isToken: false } : {}),
                      },
                  }
                : head.token === true
                  ? // CR 111.1 + CR 603.2c — "one or more tokens … enter":
                    // the token narrowing rides the filter, the batch
                    // collapse the head.
                    {
                        kind: "entered",
                        scope: head.scope,
                        filter: { isToken: true },
                        ...(head.oneOrMore === true
                            ? { oncePerEventBatch: true as const }
                            : {}),
                    }
                  : head.subtypes !== undefined
                    ? // CR 205.3 — a subtype narrowing rides the filter, and
                      // CR 111.1's "nontoken" beside it.
                      {
                          kind: "entered",
                          scope: head.scope,
                          filter: {
                              subtypes: [...head.subtypes],
                              ...(head.nontoken === true
                                  ? { isToken: false }
                                  : {}),
                          },
                      }
                    : head.permanentType !== undefined
                      ? // CR 205.2a — a card-type narrowing ("a land enters").
                        {
                            kind: "entered",
                            scope: head.scope,
                            filter: { types: [head.permanentType] },
                        }
                      : head.untapped === true
                        ? // CR 603.6a + CR 110.5b — "enters untapped": the
                          // entering permanent's tapped status as it entered.
                          {
                              kind: "entered",
                              scope: head.scope,
                              filter: { tapped: false },
                          }
                        : { kind: "entered", scope: head.scope };
        case "dies":
            // CR 603.6 — the event IS `CREATURE_DIED`, so the head carries no
            // type filter: a second authority on the same fact is a second
            // thing to get wrong.
            // The shared trigger subject's narrowing beyond the creature
            // type (a subtype, a power bound) rides the filter.
            return {
                kind: "died",
                scope: head.scope,
                ...(head.filter !== undefined
                    ? { filter: subjectFilter(head.filter) }
                    : {}),
                ...sourceExempt(head),
                ...batched(head),
                ...(head.damagedBySourceThisTurn === true
                    ? { damagedBySourceThisTurn: true as const }
                    : {}),
            };
        case "leaves":
            // CR 603.6c — the subject's narrowing ("a creature you control")
            // rides the filter, every exit zone.
            return {
                kind: "left",
                scope: head.scope,
                ...(head.filter !== undefined || head.excludeTypes !== undefined
                    ? {
                          filter: {
                              ...subjectFilter(head.filter ?? {}),
                              ...(head.excludeTypes !== undefined
                                  ? { excludeTypes: [...head.excludeTypes] }
                                  : {}),
                          },
                      }
                    : {}),
                // CR 701.8a — the departure was a destruction, by an
                // opponent's spell or ability.
                ...(head.destroyedBy !== undefined
                    ? { destroyedBy: head.destroyedBy }
                    : {}),
            };
        case "enters-or-leaves":
            return { kind: "enters-or-leaves" };
        case "enters-or-sacrificed":
            return { kind: "enters-or-sacrificed" };
        // CR 603.6c + CR 700.4 — "without dying" is every exit but the one to
        // a graveyard, for a creature of yours (the source among them).
        case "leaves-without-dying":
            return {
                kind: "left",
                scope: head.scope,
                filter: CREATURE_FILTER,
                toZone: ["exile", "hand", "library"],
                // CR 603.2c — "one or more": one firing per batch.
                ...(head.oneOrMore === true
                    ? { oncePerEventBatch: true as const }
                    : {}),
            };
        case "sacrificed":
            return {
                kind: "sacrificed",
                scope: head.scope,
                ...(head.permanentType !== undefined
                    ? { filter: { types: [head.permanentType] } }
                    : {}),
                ...(head.subtype !== undefined
                    ? { filter: { subtypes: head.subtype } }
                    : {}),
                ...(head.token === true ? { filter: { isToken: true } } : {}),
                ...(head.filter !== undefined
                    ? {
                          filter: {
                              ...(head.filter.types !== undefined
                                  ? { types: [...head.filter.types] }
                                  : {}),
                              ...(head.filter.subtypes !== undefined
                                  ? { subtypes: [...head.filter.subtypes] }
                                  : {}),
                              ...(head.filter.isToken !== undefined
                                  ? { isToken: head.filter.isToken }
                                  : {}),
                          },
                      }
                    : {}),
                ...(head.oncePerEventBatch ? { oncePerEventBatch: true } : {}),
            };
        case "library-searched":
            return { kind: "library-searched", scope: head.scope };
        case "card-drawn":
            return {
                kind: "card-drawn",
                scope: DRAW_SCOPES[head.scope],
                ...(head.exceptTurnBasedDraw === true
                    ? { exceptTurnBasedDraw: true as const }
                    : {}),
                ...(head.nthDrawThisTurn !== undefined
                    ? { nthDrawThisTurn: head.nthDrawThisTurn }
                    : {}),
            };
        case "gift-given":
            return { kind: "gift-given", scope: head.scope };
        case "spell-kicked":
            return {
                kind: "spell-kicked",
                scope: head.scope,
                ...(head.filter !== undefined ? { filter: head.filter } : {}),
            };
        case "card-milled":
            return {
                kind: "card-milled",
                scope: head.scope,
                ...(head.filter !== undefined
                    ? {
                          filter:
                              "types" in head.filter
                                  ? { types: [...head.filter.types] }
                                  : {
                                        excludeTypes: [
                                            ...head.filter.excludeTypes,
                                        ],
                                    },
                      }
                    : {}),
                ...(head.oncePerEventBatch === true
                    ? { oncePerEventBatch: true }
                    : {}),
            };
        case "expend":
            return { kind: "expend", scope: head.scope, amount: head.amount };
        case "foraged":
            return { kind: "foraged", scope: head.scope };
        case "crime-committed":
            return { kind: "crime-committed", scope: head.scope };
        case "loyalty-ability-activated":
            return { kind: "loyalty-ability-activated", scope: head.scope };
        case "counters-put":
            return {
                kind: "counters-put",
                placedBy: "you",
                scope: head.scope,
                counterType: head.counterType,
            };
        case "cards-exiled":
            return {
                kind: "cards-exiled",
                scope: head.scope,
                fromZones: [...head.fromZones],
                duringYourTurn: head.duringYourTurn,
            };
        case "life-gained":
            return { kind: "life-gained", scope: head.scope };
        case "life-gained-or-lost":
            return {
                kind: "life-gained-or-lost",
                scope: head.scope,
                duringYourTurn: head.duringYourTurn,
            };
        case "left-to-graveyard":
            return {
                kind: "left-to-graveyard",
                scope: head.scope,
                ...(head.permanentType !== undefined
                    ? { filter: { types: [head.permanentType] } }
                    : {}),
                // ADR 0182 — the shared trigger subject's narrowing ("a
                // Food", "an artifact you control"), read from the permanent's
                // last-known information (CR 603.10a).
                ...(head.filter !== undefined
                    ? { filter: subjectFilter(head.filter) }
                    : {}),
                ...(head.ownedBy !== undefined
                    ? { ownedBy: head.ownedBy }
                    : {}),
                ...(head.causedBy !== undefined
                    ? { causedBy: head.causedBy }
                    : {}),
            };
        case "library-to-graveyard":
            return { kind: "library-to-graveyard" };
        case "power-reached":
            return { kind: "power-reached", atLeast: head.atLeast };
        // CR 603.8 — the state itself rides the descriptor's `condition`
        // (`lowerTriggeredAbility`), read at every state check and never
        // again as the ability resolves.
        case "state":
            return { kind: "state" };
        case "class-level-gained":
            return { kind: "class-level-gained", level: head.level };
        case "counter-removed":
            return {
                kind: "counter-removed",
                scope: "self",
                counterType: head.counterType,
                last: true,
            };
        case "graveyard-entry":
            if (head.scope === "self")
                return { kind: "graveyard-entry", scope: "self" };
            return {
                kind: "graveyard-entry",
                graveyard: head.graveyard,
                ...(head.excludeSelf === true
                    ? { excludeSelf: true as const }
                    : {}),
                ...(head.colors !== undefined ? { colors: head.colors } : {}),
            };
        case "attacks":
            // CR 508.3a — `self` is the head as it shipped before the scoped
            // reading existed, and the field is OMITTED there rather than
            // written: a compiled "whenever this creature attacks" must stay
            // the same descriptor it has always been, byte for byte, or every
            // such card churns in the lockfile for no behaviour change.
            if (head.whileSaddled === true)
                return { kind: "attacks", whileSaddled: true };
            // CR 506.5 — "attacks alone" on any subject: the scope (left off
            // under `self`, as above) and the subject's filter.
            if (head.alone === true)
                return {
                    kind: "attacks",
                    ...(head.scope !== "self" ? { scope: head.scope } : {}),
                    ...(head.filter !== undefined
                        ? { filter: subjectFilter(head.filter) }
                        : {}),
                    alone: true,
                };
            if (head.whileYouControl !== undefined)
                return {
                    kind: "attacks",
                    whileYouControl: head.whileYouControl,
                };
            if (head.scope === "self") return { kind: "attacks" };
            // CR 508.3d + CR 603.2c — one firing for the declaration.
            if (head.oneOrMore === true)
                return {
                    kind: "attacks",
                    scope: head.scope,
                    ...attackerFilter(head),
                    ...batched(head),
                };
            return head.withCounter !== undefined
                ? {
                      kind: "attacks",
                      scope: head.scope,
                      ...attackerFilter(head),
                      withCounter: head.withCounter,
                  }
                : {
                      kind: "attacks",
                      scope: head.scope,
                      ...attackerFilter(head),
                  };
        case "attacks-or-blocks":
            return { kind: "attacks-or-blocks", scope: head.scope };
        case "blocks":
        case "becomes-blocked":
        case "blocks-or-becomes-blocked":
            return lowerBlockHead(head);
        case "enters-or-attacks":
            return { kind: "enters-or-attacks" };
        case "enters-or-upkeep":
            return { kind: "enters-or-upkeep" };
        case "combat-damage-to-player":
            return { kind: "combat-damage-to-player" };
        case "damage-dealt":
            return {
                kind: "damage-dealt",
                // CR 109.5 — "a creature you control": a source of the
                // controller's, narrowed to the creature type.
                ...(head.source === "creature-yours"
                    ? {
                          source: "yours" as const,
                          sourceFilter: {
                              types: ["Creature" as const],
                              // ADR 0182 — the subject's narrowing beyond
                              // the creature type ("a Goblin you control").
                              ...(head.sourceFilter?.subtypes !== undefined
                                  ? {
                                        subtypes: [
                                            ...head.sourceFilter.subtypes,
                                        ],
                                    }
                                  : {}),
                              ...(head.sourceFilter?.colors !== undefined
                                  ? { colors: [...head.sourceFilter.colors] }
                                  : {}),
                          },
                      }
                    : { source: head.source }),
                recipient: head.recipient,
                ...(head.combat === true ? { combat: true as const } : {}),
                ...batched(head),
            };
        case "damage-taken": {
            // CR 120.2a / 120.2b — combat only (`true`) or noncombat only
            // (`false`); absent is damage of any kind.
            const combat =
                head.damage !== undefined
                    ? { combat: head.damage === "combat" }
                    : {};
            if (head.scope === "player")
                return {
                    kind: "damage-taken",
                    scope: "player",
                    player: { relation: head.player },
                    ...combat,
                    ...batched(head),
                };
            if (isDamageTakenGroup(head)) return damageTakenGroup(head, combat);
            return { kind: "damage-taken", scope: head.scope, ...combat };
        }
        case "attacks-unblocked":
            return {
                kind: "attacks-unblocked",
                ...(head.scope !== undefined ? { scope: head.scope } : {}),
                ...(head.attacking !== undefined
                    ? { attacking: head.attacking }
                    : {}),
                ...batched(head),
            };
        case "turned-face-up":
            return { kind: "turned-face-up" };
        case "became-monstrous":
            return { kind: "became-monstrous", scope: "self" };
        case "transforms":
            return { kind: "transforms" };
        case "door-unlocked":
            return { kind: "door-unlocked" };
        case "becomes-attached":
            return { kind: "became-attached", hostType: head.hostType };
        case "becomes-tapped":
            return {
                kind: "tapped",
                scope: head.scope,
                ...(head.filter !== undefined
                    ? { filter: subjectFilter(head.filter) }
                    : {}),
            };
        case "exerted":
            return {
                kind: "exerted",
                scope: head.scope,
                ...(head.filter !== undefined
                    ? { filter: subjectFilter(head.filter) }
                    : {}),
            };
        case "tapped-for-mana":
            // CR 106.12 — the tapped permanent's noun, as the filter the
            // factory narrows by. "Land" itself is dropped where the head
            // already says it: any-scope is every land, and the host is what
            // the Aura's enchant ability admits (CR 303.4a).
            return {
                kind: "tapped-for-mana",
                scope: head.scope,
                ...(head.tapped === undefined ||
                (head.scope !== "yours" && isPlainLand(head.tapped.filter))
                    ? {}
                    : { filter: { ...head.tapped.filter } }),
            };
        case "becomes-target":
            return {
                kind: "became-target",
                ...(head.scope !== undefined ? { scope: head.scope } : {}),
                ...(head.by !== undefined ? { by: head.by } : {}),
            };
        case "cycled":
            return { kind: "cycled" };
        case "phase":
            return {
                kind: "phase",
                phase: head.phase,
                scope: head.scope,
                ...(head.phases !== undefined ? { phases: head.phases } : {}),
            };
        case "spell-cast":
            return {
                kind: "spell-cast",
                scope: head.scope,
                ...(head.filter !== undefined ? { filter: head.filter } : {}),
                ...(head.nthSpellThisTurn !== undefined
                    ? { nthSpellThisTurn: head.nthSpellThisTurn }
                    : {}),
                ...(head.castFromZone !== undefined
                    ? { castFromZone: head.castFromZone }
                    : {}),
                ...(head.duringTurnOf !== undefined
                    ? { duringTurnOf: head.duringTurnOf }
                    : {}),
                ...(head.manaValueEqualsSourceCounters !== undefined
                    ? {
                          manaValueEqualsSourceCounters:
                              head.manaValueEqualsSourceCounters,
                      }
                    : {}),
            };
    }
}

/**
 * CR 603.2b — the `$event` player field naming the player a head
 * NAMES ("each PLAYER'S upkeep" → the player whose upkeep it is,
 * `PHASE_BEGIN.activePlayerId`), or null when the head names no player. The
 * one source of "that player" for both the body and an intervening-if, so the
 * two can never disagree about who it is.
 */
function namedPlayerField(head: TriggerHeadIR): string | null {
    return head.kind === "phase" && head.namesPlayer === true
        ? "activePlayerId"
        : null;
}

/**
 * CR 603.3d + CR 601.2c — "another target …" with no earlier target on a
 * triggered ability names a target other than the ability's own source, chosen
 * as the ability goes on the stack. That reading holds only behind a head
 * naming no other object the word could mean: "whenever enchanted creature
 * attacks, another target creature" and "whenever a creature enters, another
 * target creature" are other than THAT creature, so those heads stay refused.
 */
function anotherExcludesSource(head: TriggerHeadIR): boolean {
    switch (head.kind) {
        // CR 603.2 — the reading holds only if it holds whichever half fired.
        case "union":
            return head.heads.every(anotherExcludesSource);
        case "enters":
        case "attacks":
        case "dies":
        case "becomes-tapped":
            return head.scope === "self";
        case "enters-or-attacks":
        case "turned-face-up":
        case "became-monstrous":
            return true;
        case "phase":
            return head.scope === "your";
        case "spell-cast":
            return head.scope === "you";
        default:
            return false;
    }
}

/**
 * CR 603.3d + CR 601.2c — what the body's first "another target …" is other
 * than. Behind "whenever this creature or another creature you control dies"
 * it is the creature that died, whichever it was: the source too, once it is
 * the one, but not a source that merely died beside it.
 */
function firstAnotherThan(head: TriggerHeadIR): FirstAnother | undefined {
    if (anotherExcludesSource(head)) return "source";
    return head.kind === "dies" &&
        head.orSelf === true &&
        head.oneOrMore !== true
        ? "event-object"
        : undefined;
}

/**
 * The referents this head gives the body's anaphora.
 *
 * "that card" after a dies head is the card the creature became in its
 * owner's graveyard (CR 400.7e), whatever the head's scope — the event is the
 * same `CREATURE_DIED`, and so is the card it names.
 */
function headAntecedents(head: TriggerHeadIR): SiteAntecedents {
    if (head.kind === "union") return unionAntecedents(head);
    const all = everyHeadAntecedent(head);
    return "oneOrMore" in head && head.oneOrMore === true
        ? batchAntecedents(all)
        : all;
}

/**
 * CR 603.2 + CR 608.2h — a union head fires for either of two events, so a
 * referent is one only when both halves name it, and names it the same way.
 * A `$event` field is never one: the two events are different shapes, and
 * the body of an ability listening to several cannot read them.
 */
function unionAntecedents(
    head: Extract<TriggerHeadIR, { kind: "union" }>
): SiteAntecedents {
    const first = headAntecedents(head.heads[0]) as Record<string, unknown>;
    const second = headAntecedents(head.heads[1]) as Record<string, unknown>;
    const shared = Object.fromEntries(
        Object.entries(first).filter(
            ([key, value]) =>
                key in second &&
                JSON.stringify(value) === JSON.stringify(second[key]) &&
                !JSON.stringify(value).includes("$event")
        )
    ) as SiteAntecedents;
    // CR 608.2h — when one half names the SOURCE and the other names no
    // object at all ("When this enchantment enters and whenever you expend
    // 4, put a stash counter on it"), the source is the only object the head
    // prints, so "it" is the source whichever event fired.
    const sourceOnly = [first, second].filter(
        (half) => half.object !== undefined
    );
    return sourceOnly.length === 1 &&
        JSON.stringify(sourceOnly[0]!.object) ===
            JSON.stringify({ ref: "$source" })
        ? { ...shared, object: { ref: "$source" } }
        : shared;
}

/**
 * CR 603.2c + CR 608.2h — a "one or more" head fires once for a SET of
 * objects, so it names no one of them: "that creature", "it", "that card",
 * "that much" and "those counters" would each read the first event of the
 * batch, a guess. Only the players the head names survive ("that player" is
 * the one player the creatures dealt combat damage to, two-player).
 */
function batchAntecedents(all: SiteAntecedents): SiteAntecedents {
    return {
        ...(all.player !== undefined ? { player: all.player } : {}),
        ...(all.opponent !== undefined ? { opponent: all.opponent } : {}),
    };
}

function everyHeadAntecedent(head: TriggerHeadIR): SiteAntecedents {
    const playerField = namedPlayerField(head);
    // CR 102.2 — "deals damage to AN OPPONENT" names the damaged player, who
    // is an opponent by the head's own words: both "that player" and "that
    // opponent" read `DAMAGE_DEALT.damagedPlayer`.
    const damagedOpponent =
        head.kind === "damage-dealt" && head.recipient === "opponent"
            ? { ref: "$event.damagedPlayer" }
            : null;
    // CR 102.1 — "deals damage to A PLAYER" names the damaged player too, but
    // not as an opponent: either player can be the one dealt damage, so "that
    // opponent" stays unbound behind this head. CR 510.1 — "deals combat
    // damage to a player" is the same head narrowed to combat damage, built
    // on the same `DAMAGE_DEALT` trigger, so it names the same player.
    const damagedPlayer =
        (head.kind === "damage-dealt" && head.recipient === "player") ||
        head.kind === "combat-damage-to-player"
            ? { ref: "$event.damagedPlayer" }
            : null;
    // CR 102.2 + CR 509.1h — "creatures AN OPPONENT controls attack you and
    // aren't blocked" names that opponent, the one attacking player: in this
    // two-player engine (ADR 0010) the controller's one opponent.
    const attackingOpponent =
        head.kind === "attacks-unblocked" && head.scope === "opponents"
            ? ("opponent" as const)
            : null;
    // CR 603.2 — "whenever a player / an opponent casts a spell"
    // names the caster, by the head's own words; behind "you" (and "you cast
    // this spell") the caster is the controller and "that player" is never
    // printed.
    const caster =
        head.kind === "spell-cast" &&
        (head.scope === "opponent" || head.scope === "any")
            ? { ref: "$event.caster" }
            : null;
    // CR 701.23a — "whenever an opponent searches their library" names the
    // searcher, who is "that player" of the body.
    const searcher =
        head.kind === "library-searched" ? { ref: "$event.playerId" } : null;
    // CR 121.1 — "whenever an opponent / a player draws a card" names the
    // drawer, who is "that player" of the body (`CARD_DRAWN.playerId`);
    // behind "you" the drawer is the controller.
    const drawer =
        head.kind === "card-drawn" && head.scope !== "you"
            ? { ref: "$event.playerId" }
            : null;
    // CR 702.33d — "whenever a player / an opponent kicks a spell" names the
    // kicker, who is "that player" of the body; behind "you" the kicker is the
    // controller. `SPELL_KICKED.casterId` is the kicker (`$event.casterId`).
    const kicker =
        head.kind === "spell-kicked" &&
        (head.scope === "opponents" || head.scope === "any")
            ? { ref: "$event.casterId" }
            : null;
    return {
        // CR 506.2 + CR 508.5 — the source's own attack names the player it
        // attacks; this engine is two-player (ADR 0010), so that is the
        // source's controller's one opponent.
        // CR 508.1 + CR 509.1h — "attacks and isn't blocked" is the source's
        // own attack too: the defending player is still its opponent.
        // CR 509.3c — so is "becomes blocked": the source is the attacker.
        ...((head.kind === "attacks" && head.scope === "self") ||
        (head.kind === "attacks-unblocked" && head.scope === undefined) ||
        (head.kind === "becomes-blocked" && head.scope === "self")
            ? { defendingPlayer: "opponent" as const }
            : {}),
        // CR 509.1h + CR 608.2h — "that creature" behind the source's own
        // block "by a creature" / "blocks a creature" is the creature on the
        // other side of that one pair (`$event.otherCombatant`).
        ...(isBlockHead(head) && head.scope === "self" && head.perPair === true
            ? { creature: { ref: "$event.otherCombatant" } }
            : {}),
        ...(playerField !== null
            ? { player: { ref: `$event.${playerField}` } }
            : {}),
        // CR 102.2 — "each opponent's turn" names the player as an opponent.
        ...(playerField !== null &&
        head.kind === "phase" &&
        head.scope === "opponents"
            ? { opponent: { ref: `$event.${playerField}` } }
            : {}),
        // CR 303.4b — "its controller" behind a head naming the tapped land
        // (the host, or "a Mountain is tapped") is that land's controller, not
        // the source's.
        ...(head.kind === "tapped-for-mana" &&
        (head.scope === "host" || head.names === "permanent")
            ? { landController: { ref: "$event.controllerId" } }
            : {}),
        // CR 603.6a + CR 110.2 — "its controller" / "that land's controller"
        // behind "whenever a land enters" is the entering land's controller
        // (`PERMANENT_ENTERED.controllerId`), not the source's.
        ...(head.kind === "enters" && head.permanentType === "Land"
            ? { landController: { ref: "$event.controllerId" } }
            : {}),
        // CR 106.1b — "that land | that permanent produced": the permanent a
        // tapped-for-mana head named, whose produced mana the body reads.
        // A mana ability of the source or of a creature is named by neither.
        ...(head.kind === "tapped-for-mana"
            ? {
                  tappedForMana: {
                      byController:
                          head.scope === "yours" || head.scope === "self",
                      ...(head.tapped?.noun === "land"
                          ? { noun: "land" as const }
                          : head.tapped?.noun === "nonland-permanent"
                            ? { noun: "permanent" as const }
                            : {}),
                  },
              }
            : {}),
        // CR 106.12 + CR 602.2 — "whenever a player taps a land for mana"
        // names the player who tapped it, the land's controller.
        ...(head.kind === "tapped-for-mana" && head.names === "player"
            ? { player: { ref: "$event.controllerId" } }
            : {}),
        ...(damagedOpponent !== null
            ? { player: damagedOpponent, opponent: damagedOpponent }
            : {}),
        ...(damagedPlayer !== null ? { player: damagedPlayer } : {}),
        ...(attackingOpponent !== null
            ? { player: attackingOpponent, opponent: attackingOpponent }
            : {}),
        ...(caster !== null ? { player: caster } : {}),
        ...(searcher !== null ? { player: searcher } : {}),
        ...(drawer !== null ? { player: drawer } : {}),
        ...(kicker !== null ? { player: kicker } : {}),
        // CR 603.2 + CR 608.2h — the spell a cast head fired on, for a stack
        // verb ("counter it"); `$event.spell` is the censused stack-object ref.
        ...(head.kind === "spell-cast"
            ? { spell: { ref: "$event.spell" } }
            : {}),
        // CR 120.3 — "that much" / "that many" after a damage head is the
        // damage dealt (CR 510.1 — the self combat-damage head is built on the
        // same `DAMAGE_DEALT` trigger); CR 119.9 — after a life-gain head, the
        // life gained. The two-event "gain or lose" head names no one amount,
        // so it gives none.
        ...(head.kind === "damage-dealt" ||
        head.kind === "combat-damage-to-player" ||
        head.kind === "damage-taken" ||
        head.kind === "life-gained"
            ? { amount: { ref: "$event.amount" } }
            : {}),
        // CR 122.6 — "that many" after a counters-put head is the number of
        // counters that placement put on the one creature.
        ...(head.kind === "counters-put"
            ? { amount: { ref: "$event.added" } }
            : {}),
        ...(head.kind === "dies" ||
        head.kind === "left-to-graveyard" ||
        (head.kind === "graveyard-entry" && head.scope !== "self")
            ? { card: { ref: "$event.card" } }
            : {}),
        // CR 113.8 + CR 400.7 — a self head that put the source into a
        // graveyard from the library or from anywhere (never a
        // leaves-the-battlefield ability, CR 603.6c): the card it names is
        // the source itself, a card in that graveyard, which `moveZone`
        // re-finds there by id and leaves alone once it has moved on.
        ...((head.kind === "graveyard-entry" && head.scope === "self") ||
        head.kind === "library-to-graveyard"
            ? { card: { ref: "$source" } }
            : {}),
        // CR 404.1 — only a head that pins the card's OWNER to the ability's
        // controller may put it back onto the battlefield: the engine returns
        // a card from a graveyard under the controller's control (CR 110.2a),
        // which is its owner's only here.
        ...(head.kind === "left-to-graveyard" && head.ownedBy === "you"
            ? { cardOwnedByController: true as const }
            : {}),
        // CR 109.5 + CR 113.6k — the source is a card in a graveyard, which
        // has no controller: "your graveyard" is its owner's. Both events of
        // the head carry the owner.
        ...(head.kind === "library-to-graveyard"
            ? { graveyardOwner: { ref: "$event.ownerId" } }
            : {}),
        // CR 303.4b — "that creature" behind an Aura's host-keyed head is the
        // enchanted creature, whose controller's step the head names.
        ...(head.kind === "phase" && head.scope === "host-controller"
            ? { creature: { ref: "$host" } }
            : {}),
        // CR 303.4b + CR 608.2h — "that creature" behind a head whose
        // subject is the Aura's host (it became tapped, or the target of a
        // spell or ability) is that host.
        ...((head.kind === "becomes-tapped" ||
            head.kind === "becomes-target") &&
        head.scope === "host"
            ? { creature: { ref: "$host" } }
            : {}),
        // CR 603.10a + CR 608.2h — "that creature's toughness / power / controller"
        // behind the Aura host's death is what the `CREATURE_DIED` event
        // recorded as it left: the host and the Aura may both be gone by
        // resolution, so nothing is read live.
        ...(head.kind === "dies" && head.scope === "host"
            ? {
                  diedCreature: {
                      controller: { ref: "$event.controllerId" },
                      power: { ref: "$event.power" },
                      toughness: { ref: "$event.toughness" },
                  },
              }
            : {}),
        // CR 701.26a + CR 608.2h — "that creature's controller" behind the
        // host's tap is the controller the tap event names
        // (`PERMANENT_TAPPED.controllerId`), not the live host's: the host
        // or the Aura may be gone by resolution.
        ...(head.kind === "becomes-tapped" && head.scope === "host"
            ? { creatureController: { ref: "$event.controllerId" } }
            : {}),
        // CR 701.3a + CR 608.2h — "that creature" behind "becomes attached to
        // a creature" is the host the source became attached to.
        ...(head.kind === "becomes-attached"
            ? { creature: { ref: "$event.hostPermanent" } }
            : {}),
        // CR 120.3 + CR 608.2h — "that creature" behind "deals damage to a
        // creature" is the creature the event dealt damage to.
        ...(head.kind === "damage-dealt" && head.recipient === "creature"
            ? { creature: { ref: "$event.damagedPermanent" } }
            : {}),
        // CR 506.5 + CR 608.2h — "that creature" behind "<a creature> attacks
        // alone" is the one creature declared as an attacker (Exalted's own
        // reminder, CR 702.83a).
        ...(head.kind === "attacks" &&
        head.scope !== "self" &&
        head.alone === true
            ? { creature: { ref: "$event.soleAttacker" } }
            : {}),
        // CR 510.2 + CR 608.2h — "that creature" behind "a creature you
        // control deals combat damage" is the creature that dealt it.
        ...(head.kind === "damage-dealt" && head.source === "creature-yours"
            ? { creature: { ref: "$event.damageSource" } }
            : {}),
        // CR 303.4f — an "enters" head on another creature names the creature
        // an Aura returned by the effect attaches to.
        ...(head.kind === "enters" &&
        head.scope !== "self" &&
        head.creaturesOnly
            ? { enteringCreature: { ref: "$event.instanceId" } }
            : {}),
        // CR 603.6a + CR 608.2h — "that creature" behind an "enters" head on
        // a creature other than the source is the creature that entered.
        ...(head.kind === "enters" &&
        head.scope !== "self" &&
        head.creaturesOnly
            ? { creature: { ref: "$event.instanceId" } }
            : {}),
        // CR 607.2a — "the exiled card" behind the source's own departure
        // names what this object's linked exile instruction exiled. Read
        // here so the sentence parses; the card pass (`linkExile.ts`) then
        // refuses the pair, which no Op encodes without a duration.
        ...(head.kind === "leaves" && head.scope === "self"
            ? { exiledCard: true as const }
            : {}),
        // CR 400.7d — "if you cast it" in the body asks about the cast of the
        // one permanent whose entry fired the ability.
        ...(head.kind === "enters" && head.oneOrMore !== true
            ? { enteredPermanent: true as const }
            : {}),
        // CR 603.10a + CR 122.8 — a departure head: "its / those counters"
        // are the ones the object that left had (`{ departed: true }`).
        ...(isDepartureHead(head) ? { departed: true as const } : {}),
        // CR 608.2h — "it". `headPronounReferent` is the ONE authority on
        // which object the head named (the grammar refuses the pronoun behind
        // a head that named none), and this turns its answer into the
        // selector: the source, or the attacking / blocking creature the
        // per-creature firing named (CR 508.3a / 509.3a — the censused
        // `$event.combatant` row, ADR 0049).
        ...pronounAntecedent(head),
    };
}

type BlockHeadIRKind = Extract<
    TriggerHeadIR,
    { kind: "blocks" | "becomes-blocked" | "blocks-or-becomes-blocked" }
>;

function isBlockHead(head: TriggerHeadIR): head is BlockHeadIRKind {
    return (
        head.kind === "blocks" ||
        head.kind === "becomes-blocked" ||
        head.kind === "blocks-or-becomes-blocked"
    );
}

/**
 * CR 509.3 — a block head to the engine's shape. `self` is the scope left
 * OFF, as the self heads shipped before the scoped reading existed: a compiled
 * "when this creature blocks" stays the descriptor it has always been, byte
 * for byte.
 */
function lowerBlockHead(head: BlockHeadIRKind): TriggerHead {
    return {
        kind: head.kind,
        ...(head.scope !== "self" ? { scope: head.scope } : {}),
        ...(head.filter !== undefined
            ? { filter: subjectFilter(head.filter) }
            : {}),
        ...(head.perPair === true ? { perPair: true as const } : {}),
        ...(head.objectFilter !== undefined
            ? { objectFilter: subjectFilter(head.objectFilter) }
            : {}),
        ...batched(head),
    };
}

/**
 * CR 603.6c + CR 603.10a (issue #11428) — the head fires on an object LEAVING
 * the battlefield, and the engine's event for it is a `PERMANENT_LEFT` or a
 * `CREATURE_DIED`: "its / those counters" and "if it had counters on it" name
 * that object's last-known counters (`{ departed: true }`).
 */
function isDepartureHead(head: TriggerHeadIR): boolean {
    return (
        head.kind === "dies" ||
        head.kind === "leaves" ||
        head.kind === "left-to-graveyard"
    );
}

/** The `object` antecedent a head supplies, if any (see `headAntecedents`). */
function pronounAntecedent(head: TriggerHeadIR): {
    readonly object?: EffectObjectSelector;
} {
    const referent = headPronounReferent(head);
    if (referent === null) return {};
    return {
        object:
            referent === "source"
                ? { ref: "$source" }
                : referent === "host"
                  ? { ref: "$host" }
                  : referent === "damage-source"
                    ? { ref: "$event.damageSource" }
                    : referent === "sole-attacker"
                      ? { ref: "$event.soleAttacker" }
                      : referent === "entering-creature"
                        ? { ref: "$event.instanceId" }
                        : referent === "tapped-permanent"
                          ? { ref: "$event.permanentId" }
                          : { ref: "$event.combatant" },
    };
}

/**
 * CR 603.4 — the subject of a "controls no" count, as the engine reads it.
 * CR 506.2 — in a two-player game the defending player is the nonactive
 * player, the attacking source controller's one opponent: the same collapse
 * {@link headAntecedents} makes for the body's "defending player".
 */
const CONTROLS_SUBJECT: Record<
    Exclude<ControlsSubjectIR, "you">,
    ControlsSubject
> = {
    "defending-player": "opponent",
    // CR 102.2 — every opponent at once, not some one of them.
    "your-opponents": "each-opponent",
    "a-player": "any-player",
    // CR 614.12a — the player the source chose as it entered.
    "chosen-player": "chosen-player",
};

/** CR 603.4 — the condition IR to the engine's shape. */
export function lowerCondition(
    condition: TriggerConditionIR,
    head: TriggerHeadIR,
    kickers: readonly KickerCost[]
): TriggerCondition | string {
    switch (condition.kind) {
        case "kicked-permanent": {
            // CR 702.33e/f — a NAMED kicker's payment record, read off the
            // permanent entering. An unnamed "if it was kicked" reads the same
            // record when the card prints one single kicker: paying that cost
            // is all "kicked" can mean there (CR 702.33d).
            // CR 702.33d — behind "when you cast this spell" the record is the
            // spell's own, and both forms read it.
            const casting = head.kind === "spell-cast" && head.scope === "self";
            if (!casting && (head.kind !== "enters" || head.scope !== "self"))
                return '"if it was kicked" needs a head that fires when this permanent enters';
            if (condition.kicked.kind === "evidence" && casting)
                return '"if evidence was collected" is no gate behind a cast head';
            if (condition.kicked.kind === "gift" && casting)
                return '"if the gift was promised" is no gate behind a cast head';
            const value = kickedValue(condition.kicked, kickers);
            if (!value.ok) return value.reason;
            if (condition.kicked.kind === "any") {
                if (casting) return { kind: "spell-kicked" };
                const [lone, ...others] = kickers;
                return lone !== undefined &&
                    others.length === 0 &&
                    lone.multi !== true &&
                    lone.keyword === undefined
                    ? { kind: "kicker-paid", kickerId: lone.id }
                    : 'an unnamed "if it was kicked" gates a permanent only behind one single kicker (CR 702.33d)';
            }
            const paid = value.value as { additionalCostPaid?: string };
            if (paid.additionalCostPaid === undefined)
                return "a named kicker reads its own payment record";
            return { kind: "kicker-paid", kickerId: paid.additionalCostPaid };
        }
        case "controls": {
            if (!("atMost" in condition))
                return {
                    kind: "controls",
                    filter: condition.filter,
                    atLeast: condition.atLeast,
                };
            // CR 506.2 — "defending player" exists only behind the source's
            // own attack; the head's antecedents are the one authority on
            // that, as they are for the body's "defending player".
            if (
                condition.player === "defending-player" &&
                headAntecedents(head).defendingPlayer === undefined
            )
                return '"defending player" in the condition names no player the head introduced';
            // CR 109.5 — "you" is the count's unnamed player, the shape every
            // other "you control" condition lowers to.
            return {
                kind: "controls",
                ...(condition.player === "you"
                    ? {}
                    : { player: CONTROLS_SUBJECT[condition.player] }),
                filter: condition.filter,
                atMost: condition.atMost,
            };
        }
        case "all-of": {
            const [count, hand] = condition.conditions;
            const lowered = lowerCondition(count, head, kickers);
            if (typeof lowered === "string") return lowered;
            return {
                kind: "all-of",
                conditions: [
                    lowered,
                    { kind: "hand-count", atMost: hand.atMost },
                ],
            };
        }
        case "chosen-color-not-most-common":
            // CR 614.12a — the colour and the player the source chose as it
            // entered, so no head has to introduce anyone.
            return {
                kind: "chosen-color-not-most-common",
                player: condition.player,
                filter: condition.filter,
            };
        case "controls-at-least":
            // CR 109.5 — "you" is the ability's controller, the shape the
            // singular "if you control a Goblin" lowers to; CR 102.2 — "an
            // opponent" is some opponent meeting the count.
            return condition.player === "you"
                ? {
                      kind: "controls",
                      filter: condition.filter,
                      atLeast: condition.atLeast,
                  }
                : {
                      kind: "controls",
                      player: "opponent",
                      filter: condition.filter,
                      atLeast: condition.atLeast,
                  };
        case "self-has-type":
            return { kind: "self-has-type", type: condition.type };
        case "self-on-battlefield":
            return { kind: "self-on-battlefield" };
        case "has-counters":
            // CR 603.10a — "it had counters on it" names the object whose
            // departure fired the head; only a departure head has one.
            if (condition.object === "departed" && !isDepartureHead(head))
                return '"it had counters on it" needs a leaves-the-battlefield head';
            return { kind: "has-counters", object: condition.object };
        case "you-are-monarch":
            return { kind: "you-are-monarch" };
        case "you-have-max-speed":
            return { kind: "you-have-max-speed" };
        case "graveyard-count":
            // CR 603.4 + CR 109.5 — "your graveyard" is the ability
            // controller's, re-read as the trigger resolves.
            return {
                kind: "graveyard-count",
                atLeast: condition.atLeast,
                ...(condition.types !== undefined && {
                    types: condition.types,
                }),
                ...(condition.subtypes !== undefined && {
                    subtypes: condition.subtypes,
                }),
            };
        case "controls-more": {
            // CR 603.4 — "that player" must be a player the head introduced,
            // or the comparison is about nobody.
            if (condition.subject === "opponent")
                return {
                    kind: "controls-more",
                    subject: { kind: "opponent" },
                    than: condition.than,
                    filter: condition.filter,
                };
            if (condition.subject === "any-player")
                return {
                    kind: "controls-more",
                    subject: { kind: "any-player" },
                    than: condition.than,
                    filter: condition.filter,
                };
            const eventField = namedPlayerField(head);
            if (eventField === null)
                return '"that player" in the condition names no player the head introduced';
            return {
                kind: "controls-more",
                subject: { kind: "event-player", eventField },
                than: condition.than,
                filter: condition.filter,
            };
        }
        case "self-in-graveyard":
            // CR 404.2 — the bare form needs the graveyard zone beside it, so
            // the triggered-ability caller lowers it; any other caller has no
            // zone to give it. The pile-order clause is a predicate of its own.
            if (condition.creatureCardAbove === true)
                return { kind: "graveyard-creature-above" };
            return "a graveyard-zone condition is not a board predicate";
        case "basic-land-types": {
            // CR 305.6 — "among lands THAT PLAYER controls": the head must
            // name the player, or the condition counts nobody's lands.
            const eventField = namedPlayerField(head);
            if (eventField === null)
                return '"that player" in the condition names no player the head introduced';
            return {
                kind: "basic-land-types",
                player: { eventField },
                atLeast: condition.atLeast,
            };
        }
        case "hand-count": {
            // CR 402.1 — "that player has … cards in hand": the head must
            // name the player, or the condition counts nobody's hand.
            const eventField = namedPlayerField(head);
            if (eventField === null)
                return '"that player" in the condition names no player the head introduced';
            return {
                kind: "hand-count",
                player: { eventField },
                atMost: condition.atMost,
            };
        }
        case "no-mana-spent-to-cast":
            // CR 601.2h — "it" is the spell another player's (or any) cast
            // head introduced; "when you cast this spell" prints "this spell".
            return head.kind === "spell-cast" && head.scope !== "self"
                ? {
                      kind: "no-mana-spent-to-cast",
                      ...(condition.colored ? { colored: true } : {}),
                  }
                : '"no mana was spent to cast it" needs a head that introduced the spell cast';
        case "was-cast":
            // CR 400.7d — "it" is the permanent whose entry this firing is
            // about, the source or the one another "enters" head names; the
            // entry event carries its cast. A batch names no single "it".
            return head.kind === "enters" && head.oneOrMore !== true
                ? { kind: "was-cast", ...condition.test }
                : '"if you cast it" needs a head that fires when one permanent enters';
        case "entered-or-cast-from-graveyard":
            // CR 603.4 — "it" is the ONE permanent an "enters" head
            // introduced; the event it entered on records its owner and its
            // cast, whose graveyard "your graveyard" asks about.
            if (condition.graveyard === "yours")
                return head.kind === "enters" && head.oneOrMore !== true
                    ? {
                          kind: "entered-or-cast-from-graveyard",
                          graveyard: "yours",
                      }
                    : '"if it entered from your graveyard" needs a head that fires when one permanent enters';
            // CR 603.4 — "they" are the permanents a "one or more … enter"
            // head introduced; the event each of them entered on carries the
            // provenance the condition reads.
            return head.kind === "enters" && head.oneOrMore === true
                ? { kind: "entered-or-cast-from-graveyard" }
                : '"if they entered or were cast from a graveyard" needs a head that introduced the entering permanents';
        case "card-left-your-graveyard-this-turn":
            // CR 109.5 — "your graveyard" is the ability controller's,
            // whoever the head names.
            return { kind: "card-left-your-graveyard-this-turn" };
        case "attacker-blocked-only-by":
            // CR 509.3b — "that creature" is the one attacker this firing's
            // pair names, and "other" is other than the source, so only the
            // source's own "blocks a creature" introduces both.
            return head.kind === "blocks" &&
                head.scope === "self" &&
                head.perPair === true &&
                head.oneOrMore !== true
                ? {
                      kind: "attacker-blocked-only-by",
                      filter: condition.filter,
                      othersAtLeast: condition.othersAtLeast,
                  }
                : '"blocking that creature" in the condition needs a head whose source blocks one creature';
        case "departed-not-sacrificed":
            // CR 603.4 — "it" is the permanent a put-into-a-graveyard head
            // introduced; that departure's event carries the cause the
            // condition reads.
            return head.kind === "left-to-graveyard"
                ? { kind: "departed-not-sacrificed" }
                : '"if it wasn\'t sacrificed" needs a head that introduced the permanent put into a graveyard';
        case "departed-not-token":
            // CR 603.4 + CR 700.4 — "it" is the creature a "dies" head
            // introduced; that death's event carries the token status the
            // condition reads. "One or more" names no single "it"; an
            // enchanted creature's death stays unread here (no card prints
            // the pair, so the host head is not widened to it).
            return head.kind === "dies" &&
                head.scope !== "host" &&
                head.oneOrMore !== true
                ? { kind: "departed-not-token" }
                : '"if it isn\'t a token" needs a head that introduced the creature that died';
        case "self-did-not-attack-this-turn":
            // CR 603.4 — the source's own `hasAttackedThisTurn` marker, kept
            // through the cleanup step: a fact about the turn so far that
            // every head can ask after.
            return { kind: "self-did-not-attack-this-turn" };
        case "self-dealt-damage-to-opponent-this-turn":
            // CR 603.4 — the source's own `dealtDamageToOpponentThisTurn`
            // flag, kept through the cleanup step: a fact about the turn so
            // far that every head can ask after.
            return { kind: "self-dealt-damage-to-opponent-this-turn" };
        case "self-attacked-or-blocked-this-combat":
            // CR 511.2 + CR 603.4 — "this combat" is the one whose end of
            // combat step fires the head; behind any other head the source's
            // markers would answer for a combat the line never names.
            return head.kind === "phase" &&
                head.phase === "END_OF_COMBAT" &&
                head.phases === undefined
                ? { kind: "self-attacked-or-blocked-this-combat" }
                : '"if this creature attacked or blocked this combat" needs an end-of-combat head';
        case "no-mana-added-by-this-ability-this-turn":
            // CR 603.4 — read off the source's record of THIS ability's
            // resolutions that added mana, never a count of triggerings.
            return { kind: "no-mana-added-by-this-ability-this-turn" };
        case "cards-drawn-this-turn":
            // CR 603.4 + CR 109.5 — "you" is the ability's controller, so no
            // head has to introduce anyone.
            return {
                kind: "cards-drawn-this-turn",
                atLeast: condition.atLeast,
            };
        case "spells-cast-this-turn":
            // CR 603.4 + CR 109.5 — "you" is the ability's controller, so no
            // head has to introduce anyone.
            return {
                kind: "spells-cast-this-turn",
                atLeast: condition.atLeast,
                excludeType: condition.excludeType,
            };
        case "life-changed-this-turn":
            // CR 119.3 + CR 603.4 — the per-turn tallies, the same shape on
            // both sides.
            return {
                kind: "life-changed-this-turn",
                player: condition.player,
                directions: [...condition.directions],
                combine: condition.combine,
                ...(condition.atLeast !== undefined
                    ? { atLeast: condition.atLeast }
                    : {}),
            };
    }
}

/** The trigger heads whose `self` scope means the source has left the battlefield. */
const SELF_DEPARTURE_HEADS: ReadonlySet<TriggerHeadIR["kind"]> = new Set([
    "dies",
    "leaves",
    "left-to-graveyard",
    "enters-or-leaves",
    "sacrificed",
]);

/** CR 603.2 — the heads a union fires on, or the head itself. */
function headHalves(head: TriggerHeadIR): readonly TriggerHeadIR[] {
    return head.kind === "union" ? head.heads : [head];
}

/** CR 603.6a — the one permanent an "enters" head fired on, other than the
 *  source's own entry; null for a batch (CR 603.2c), which names no one. */
function enteredObject(
    head: TriggerHeadIR
): SiteAntecedents["headObject"] | null {
    if (
        head.kind !== "enters" ||
        head.scope === "self" ||
        head.oneOrMore === true
    )
        return null;
    return {
        object: { ref: "$event.instanceId" },
        noun: head.creaturesOnly
            ? "creature"
            : head.permanentType === "Land"
              ? "land"
              : "permanent",
    };
}

/**
 * CR 608.2c — a head whose subject is ONE object other than the source, which a
 * later "that creature" may mean. A step ("at the beginning of combat on your
 * turn") and a declaration as a whole ("whenever you attack", CR 508.3d) name
 * no such object.
 */
function subjectIsAnotherObject(head: TriggerHeadIR): boolean {
    if (!("scope" in head) || head.scope === "self") return false;
    return head.kind === "attacks"
        ? head.oneOrMore !== true
        : head.kind !== "phase";
}

/** CR 301.5a / CR 303.4b — the sentence acts on the source's host. */
function readsHost(sentence: EffectSentenceIR): boolean {
    return namesHost(sentence);
}

/** CR 303.4f — a (possibly optional or paid) "return this card from your
 *  graveyard to the battlefield" naming no host: the activated site's form
 *  only. A trigger printing it on an Aura would owe the host choice the effect
 *  leaves open. A return that enters ATTACKING is a creature's (CR 508.4), so
 *  it owes none. */
function returnsSelfToBattlefieldUnattached(
    sentence: EffectSentenceIR
): boolean {
    if (sentence.kind === "optional" || sentence.kind === "pay-mana-then")
        return returnsSelfToBattlefieldUnattached(sentence.effect);
    return (
        sentence.kind === "return-self-from-graveyard" &&
        sentence.to === "battlefield" &&
        sentence.attacking !== true &&
        sentence.attachedTo === undefined
    );
}

/** CR 603.7a — "return this card from your graveyard to the battlefield
 *  tapped at the beginning of the next end step", the delayed form. */
function isDelayedSelfReturn(sentence: EffectSentenceIR): boolean {
    return (
        sentence.kind === "return-self-from-graveyard" &&
        sentence.delayed !== undefined
    );
}

/** CR 113.6m — a (possibly optional or paid) "return this card from your
 *  graveyard". */
function returnsSelfFromGraveyard(sentence: EffectSentenceIR): boolean {
    if (sentence.kind === "optional" || sentence.kind === "pay-mana-then")
        return returnsSelfFromGraveyard(sentence.effect);
    return sentence.kind === "return-self-from-graveyard";
}

export function lowerTriggeredAbility(input: {
    readonly id: string;
    readonly oracleText: string;
    /** CR 201.5 — the card's printed name, for the prompts a body emits. */
    readonly cardName: string;
    /** CR 303.4f — the printed source is no Aura, so returning it to the
     *  battlefield owes no host. Absent where the source is unknown (a
     *  granted ability) or is an Aura. */
    readonly sourceNotAura?: true;
    readonly head: TriggerHeadIR;
    readonly condition?: TriggerConditionIR;
    /** CR 603.2 — "This ability triggers only twice each turn." */
    readonly maxTriggersPerTurn?: number;
    /** CR 603.2h — "Do this only once each turn." */
    readonly oncePerTurnAction?: true;
    /** CR 608.2c — "… unless it came under your control this turn." */
    readonly unlessSourceCameUnderControlThisTurn?: true;
    /** CR 603.7a / 603.7b — "Until end of turn, whenever …": the ability a
     *  spell's resolution creates for that turn. The spell is the ability's
     *  zone: it functions from the graveyard (CR 113.6b). */
    readonly untilEndOfTurn?: true;
    readonly effects: readonly EffectSentenceIR[];
    /** CR 702.33e — the card's kicker costs, for a sentence that reads them. */
    readonly kickers?: readonly KickerCost[];
    /** CR 107.3m — the card's printed mana cost has an {X} pip. */
    readonly castX?: boolean;
    /** CR 113.1a — see `SiteOptions.grantQuotedAbility`. */
    readonly grantQuotedAbility?: SiteOptions["grantQuotedAbility"];
}): LowerTriggerResult {
    // CR 113.6b — "if this card is in your graveyard" is the ability's zone.
    // Only a phase head or another-permanent "enters" head has a factory that
    // functions from the graveyard.
    // CR 113.6b — a body that returns the SOURCE from the graveyard names the
    // zone it functions from (Squee, Goblin Nabob).
    const fromGraveyard =
        input.condition?.kind === "self-in-graveyard" ||
        input.untilEndOfTurn === true ||
        input.effects.some(returnsSelfFromGraveyard);
    // CR 603.4 — the bare "if this card is in your graveyard" names the zone
    // AND is checked again as the ability resolves, so it is carried beside the
    // zone. Any other intervening-if lowers through `lowerCondition`.
    const bareZoneCondition =
        input.condition?.kind === "self-in-graveyard" &&
        input.condition.creatureCardAbove !== true;
    // CR 113.6b — an "enters" head on ANOTHER permanent (scope not `self`) also
    // has a graveyard-zone factory: `enteredTrigger` takes the zone, and the
    // graveyard scan fires it when a different permanent enters.
    // CR 603.7a — the one head an until-end-of-turn spell trigger has a
    // fixture behind: "a creature you control attacks and isn't blocked".
    const untilEndOfTurnHead =
        input.untilEndOfTurn === true &&
        input.head.kind === "attacks-unblocked" &&
        input.head.scope === "yours";
    // No card prints the bare form on a permanent: refused until one earns it.
    if (
        input.head.kind === "attacks-unblocked" &&
        input.head.scope === "yours" &&
        input.untilEndOfTurn !== true
    )
        return {
            ok: false,
            reason: '"a creature you control attacks and isn\'t blocked" is read only behind "Until end of turn," (CR 603.7a)',
        };
    if (input.untilEndOfTurn === true && !untilEndOfTurnHead)
        return {
            ok: false,
            reason: '"Until end of turn" needs a "a creature you control attacks and isn\'t blocked" head (CR 603.7a)',
        };
    const graveyardCapableHead =
        input.head.kind === "phase" ||
        (input.head.kind === "enters" && input.head.scope !== "self") ||
        // CR 508.3d — "whenever you attack with one or more <objects>": one
        // event for the declaration, watched from the graveyard. The per-
        // creature form is fanned out for battlefield sources only.
        (input.head.kind === "attacks" &&
            input.head.scope === "yours" &&
            input.head.oneOrMore === true) ||
        untilEndOfTurnHead ||
        // CR 121.1 + CR 113.6m — "when you draw your third card in a turn,
        // return this card from your graveyard": the graveyard scan watches
        // every draw, so the card must already be there as the card is drawn.
        input.head.kind === "card-drawn";
    // CR 303.4f — an Aura put onto the battlefield by an effect naming no host
    // has its controller choose one as it enters, a choice this lowering does
    // not raise. A non-Aura source needs none; the draw and "at the beginning
    // of" heads have a fixture for it on this slot, and so does the delayed
    // return behind another permanent's "enters" head (CR 603.7a).
    const hostlessReturn =
        input.sourceNotAura === true &&
        (input.head.kind === "card-drawn" ||
            input.head.kind === "phase" ||
            (input.head.kind === "enters" &&
                input.head.scope !== "self" &&
                input.effects.every(isDelayedSelfReturn)));
    if (
        !hostlessReturn &&
        input.effects.some(returnsSelfToBattlefieldUnattached)
    )
        return {
            ok: false,
            reason: 'a triggered "return this card from your graveyard to the battlefield" names no host for an Aura (CR 303.4f) and has no fixture on this slot',
        };
    if (fromGraveyard && !graveyardCapableHead)
        return {
            ok: false,
            reason: 'a graveyard-zone ability needs an "at the beginning of", another-permanent "enters", "you attack with one or more" or draw head (CR 113.6m)',
        };
    // CR 603.4 — the cycled factory takes no intervening-if, so a condition
    // behind this head would be dropped silently: refuse it instead.
    // The state trigger likewise has no gate of its own beyond its predicate.
    if (
        (input.head.kind === "cycled" || input.head.kind === "power-reached") &&
        input.condition !== undefined
    )
        return {
            ok: false,
            reason: "an intervening-if behind a cycle head is not read",
        };
    // CR 603.8 — a state head IS its condition: an intervening "if" beside
    // it would be a second gate the descriptor's one `condition` cannot hold.
    if (input.head.kind === "state" && input.condition !== undefined)
        return {
            ok: false,
            reason: "an intervening-if behind a state head is not read",
        };
    // CR 603.4 — "if you haven't added mana with this ability this turn" reads
    // the source's record of mana this ability added; only an "at the
    // beginning of" head has a fixture behind it, so any other head refuses.
    const onceEachTurn =
        input.condition?.kind === "no-mana-added-by-this-ability-this-turn";
    if (onceEachTurn && input.head.kind !== "phase")
        return {
            ok: false,
            reason: '"if you haven\'t added mana with this ability this turn" needs an "at the beginning of" head',
        };
    // CR 603.2 — "for the first time each turn" is the ability's own cap of
    // one; a printed limit sentence beside it would be a second count the
    // one `maxTriggersPerTurn` cannot hold, so the pair is refused.
    const firstTimeEachTurn =
        input.head.kind === "becomes-target" &&
        input.head.firstTimeEachTurn === true;
    if (firstTimeEachTurn && input.maxTriggersPerTurn !== undefined)
        return {
            ok: false,
            reason: '"for the first time each turn" beside a second per-turn limit is not read',
        };
    // CR 603.2 — only a head whose factory counts triggerings per source can
    // carry the cap; any other refuses rather than drop it. The graveyard scan
    // does not count them either, so the cap would be lost there.
    if (
        input.maxTriggersPerTurn !== undefined &&
        (fromGraveyard ||
            (input.head.kind !== "phase" &&
                input.head.kind !== "becomes-target" &&
                input.head.kind !== "life-gained" &&
                input.head.kind !== "life-gained-or-lost" &&
                input.head.kind !== "cards-exiled" &&
                // CR 700.13 — the cap counts crimes on the watching permanent.
                input.head.kind !== "crime-committed" &&
                // CR 603.2c — another permanent entering or dying, one at a
                // time or "one or more" as a batch: the cap counts the
                // firings on the watching permanent. The source's own entry
                // or death is a new object each time, so a cap there counts
                // nothing.
                !(
                    (input.head.kind === "enters" ||
                        input.head.kind === "dies") &&
                    input.head.scope !== "self" &&
                    input.head.scope !== "host"
                ) &&
                // The tally lives on a permanent; "when you cast this spell"
                // triggers from the stack.
                (input.head.kind !== "spell-cast" ||
                    input.head.scope === "self")))
    )
        return {
            ok: false,
            reason: "a per-turn trigger limit behind this head is not read",
        };
    // CR 603.2h — "Do this only once each turn" is gated on the source's
    // action record, which the graveyard scan never reads, and a second
    // per-turn limit beside it is a count the action gate does not hold.
    if (
        input.oncePerTurnAction === true &&
        (fromGraveyard ||
            onceEachTurn ||
            firstTimeEachTurn ||
            input.maxTriggersPerTurn !== undefined)
    )
        return {
            ok: false,
            reason: '"Do this only once each turn" beside a graveyard zone or a second per-turn limit is not read',
        };
    // CR 603.4 — the mana-added record lives on a battlefield permanent; a
    // card in a graveyard keeps none.
    if (onceEachTurn && fromGraveyard)
        return {
            ok: false,
            reason: "the mana an ability added is not recorded on a graveyard-zone ability",
        };
    // CR 603.10a + CR 301.5a — a leaves-the-battlefield trigger of the source
    // itself resolves after the Equipment has left, so "equipped creature"
    // would need the host as last-known information, which `$host` (seeded
    // from the live attachment) does not carry: refused rather than inert.
    // CR 303.4b — the same holds when the departing object IS the host ("when
    // enchanted creature dies, … enchanted creature"): it is gone by the time
    // the ability resolves, so `$host` names nothing.
    if (
        headHalves(input.head).some(
            (half) =>
                "scope" in half &&
                (half.scope === "self" || half.scope === "host") &&
                SELF_DEPARTURE_HEADS.has(half.kind)
        ) &&
        input.effects.some(readsHost)
    )
        return {
            ok: false,
            reason: "a leaves-the-battlefield trigger cannot read its source's host from the live attachment (CR 603.10a)",
        };
    // CR 603.8 — a state head's state is the descriptor's condition.
    const conditionIR =
        input.head.kind === "state" ? input.head.condition : input.condition;
    const condition: TriggerCondition | string | undefined = bareZoneCondition
        ? { kind: "self-in-graveyard" }
        : conditionIR !== undefined
          ? lowerCondition(conditionIR, input.head, input.kickers ?? [])
          : undefined;
    if (typeof condition === "string") return { ok: false, reason: condition };
    const narrowing = counterNarrowing(input.head);
    // The descriptor holds ONE condition, and a union or "<self> or another"
    // head would gate the half that printed no counter too.
    if (
        narrowing !== undefined &&
        (condition !== undefined ||
            input.head.kind === "union" ||
            ("orSelf" in input.head && input.head.orSelf === true))
    )
        return {
            ok: false,
            reason: "a counter-narrowed subject beside a second condition or subject is not read",
        };
    const gate: typeof condition =
        narrowing === undefined
            ? condition
            : {
                  kind: "has-counters",
                  object: "departed",
                  ...(narrowing.type !== undefined
                      ? { counterType: narrowing.type }
                      : {}),
              };
    const headRead = headAntecedents(input.head);
    // CR 608.2h — a source-subject intervening-if gives "it" its referent when
    // the head names none.
    const headAntecedentsRead: SiteAntecedents = !conditionNamesSource(
        input.condition
    )
        ? headRead
        : headRead.object === undefined
          ? { ...headRead, object: { ref: "$source" } }
          : // "Whenever another creature enters, if this creature didn't attack
            // this turn, untap it" names two creatures before "it": unbound.
            enteredObject(input.head) !== null
            ? { ...headRead, object: undefined }
            : headRead;
    // CR 608.2c — a head whose subject is not the source names a creature a
    // later "that creature" may mean, beside any target the body announces.
    const antecedents: SiteAntecedents = headHalves(input.head).some(
        subjectIsAnotherObject
    )
        ? { ...headAntecedentsRead, headSubjectIsObject: true as const }
        : headAntecedentsRead;
    // CR 608.2h — the head's "it" reaches the FIRST sentence and no further
    // (`laterAntecedents`).
    const headObject = enteredObject(input.head);
    const laterSentenceAntecedents: SiteAntecedents = {
        ...laterAntecedents(antecedents),
        ...(headObject === null ? {} : { headObject }),
    };
    // CR 608.2b — "This ability still resolves if its target becomes
    // illegal" is the ability's, whichever sentence carries it. Only an
    // entered head's factory forwards it.
    const resolvesIfTargetsIllegal =
        input.head.kind === "enters" &&
        input.head.scope === "self" &&
        input.effects.some(
            (e) => e.kind === "exchange-control" && e.resolvesIfTargetIllegal
        );
    // CR 504.1 — "at the beginning of your draw step" fires after the
    // turn-based draw, the draw a body's "additional cards" are counted from.
    const ownDrawStep =
        input.head.kind === "phase" &&
        input.head.phase === "DRAW" &&
        input.head.scope === "your" &&
        input.head.phases === undefined;
    // CR 603.7 — a phase head on the controller's own turn at a step before the
    // end step: "your next end step" is then this turn's.
    const ownTurnBeforeEndStep =
        input.head.kind === "phase" &&
        input.head.scope === "your" &&
        input.head.phases === undefined &&
        OWN_TURN_STEPS_BEFORE_END.has(input.head.phase);
    const sourceEntered =
        input.head.kind === "enters" && input.head.scope === "self";
    const sourceCastX = input.castX === true && sourceEntered;
    const walk = new SentenceWalk(
        new TargetSlots(firstAnotherThan(input.head))
    );
    const ops: EffectOp[] = [];
    for (const [index, sentence] of input.effects.entries()) {
        const groupsBefore = walk.targets.requirements().length;
        // CR 107.3 — a triggered ability has no cost and announces nothing,
        // so an X in its body has no value to read — except, CR 107.3m, the
        // card's own enters trigger, whose X is the one its spell was cast
        // with.
        const result = lowerSentence(sentence, walk, {
            allowX: false,
            ...(sourceCastX ? { sourceCastX: true as const } : {}),
            ...(sourceEntered ? { sourceEntered: true as const } : {}),
            functionsFromGraveyard: fromGraveyard,
            ...(ownDrawStep ? { ownDrawStep: true as const } : {}),
            ...(ownTurnBeforeEndStep
                ? { ownTurnBeforeEndStep: true as const }
                : {}),
            ...(resolvesIfTargetsIllegal
                ? { resolvesIfTargetsIllegal: true as const }
                : {}),
            selfName: input.cardName,
            ...(input.grantQuotedAbility !== undefined
                ? { grantQuotedAbility: input.grantQuotedAbility }
                : {}),
            antecedents: index === 0 ? antecedents : laterSentenceAntecedents,
            ...(input.kickers !== undefined ? { kickers: input.kickers } : {}),
        });
        if (!result.ok) return { ok: false, reason: result.reason };
        // CR 202.3 — a later sentence's unnamed comparison may be with what an
        // earlier one acted on; only the opening one is surely the event's.
        if (
            index > 0 &&
            walk.targets
                .requirements()
                .slice(groupsBefore)
                .some((group) => group.mvBelowEventObject === true)
        )
            return {
                ok: false,
                reason: '"with lesser mana value" in a later sentence may compare with an object an earlier one named (CR 608.2c)',
            };
        ops.push(...result.value);
    }

    // CR 702.33g — as on the activated site, and unreachable for the same
    // reason: no `kickedTargetRequirement` twin on a triggered ability, so the
    // swap has nowhere to land if the grammar ever reads one here.
    if (walk.targets.kickedRequirement() !== undefined)
        return {
            ok: false,
            reason: "an ability cannot swap in a kicked target announcement (CR 702.33g)",
        };
    // CR 702.33g (issue #4220) — the OTHER encoding, refused here for the same
    // reason: only a SPELL's announcement filters its group list by the kicker
    // payment (`castAnnouncedTargetGroups`), so a gated group declared at this
    // site would be announced on every activation.
    if (walk.targets.hasKickerGatedGroup())
        return {
            ok: false,
            reason: "an ability cannot announce a target only if kicked (CR 702.33g)",
        };
    // CR 603.3d — a triggered ability's targets are announced as it goes on
    // the stack. A second group is declared only behind a head whose factory
    // carries it (`TARGET_GROUP_HEADS`); `declareTargets` refuses it elsewhere.
    const head = lowerHead(input.head);
    const declared: {
        targetRequirement?: TargetRequirement;
        additionalTargetRequirements?: TargetRequirement[];
    } = {};
    const targetError = declareTargets(
        declared,
        walk.targets.requirements(),
        TARGET_GROUP_HEADS.has(head.kind)
    );
    if (targetError !== null) return { ok: false, reason: targetError };
    // CR 603.2h — the indicated action is the body's ONE "you may" decision,
    // a top-level `mayPay`: its bind is what a "yes" records. A body with no
    // such decision (or several) names no single action to take.
    let oncePerTurnAction: string | undefined;
    if (input.oncePerTurnAction === true) {
        const decisions = ops.filter(
            (op): op is Extract<EffectOp, { op: "mayPay" }> =>
                op.op === "mayPay"
        );
        if (decisions.length !== 1)
            return {
                ok: false,
                reason: '"Do this only once each turn" needs exactly one "you may" decision in the body',
            };
        oncePerTurnAction = decisions[0]!.bind;
    }

    // CR 608.2c + CR 608.2h — "unless it came under your control this turn":
    // the body runs only if the source has been under its controller's control
    // since the turn began, read as the source last existed (a blink in
    // response must not launder it). A body that announces targets or binds
    // a pick is refused: the branch would re-run its suspending Ops.
    let exempted: EffectOp[] | undefined;
    if (input.unlessSourceCameUnderControlThisTurn === true) {
        // The kicker gate below already owns the one `if` around the body.
        if (
            condition?.kind === "kicker-paid" ||
            condition?.kind === "spell-kicked"
        )
            return {
                ok: false,
                reason: '"unless it came under your control this turn" beside a kicker condition is not read',
            };
        if (
            walk.targets.requirements().length > 0 ||
            ops.some((op) => op.op === "choice" || op.op === "mayPay")
        )
            return {
                ok: false,
                reason: '"unless it came under your control this turn" behind a body that targets or asks a choice is not read',
            };
        exempted = [
            {
                op: "if",
                predicate: {
                    objectMatchesFilter: { ref: "$source" },
                    filter: { controlledSinceTurnStart: true },
                    lastKnown: true,
                },
                then: ops,
            },
        ];
    }

    return {
        ok: true,
        ability: {
            id: input.id,
            oracleText: input.oracleText,
            head: narrowing === undefined ? head : withoutEmptyFilter(head),
            ...(gate !== undefined ? { condition: gate } : {}),
            ...(firstTimeEachTurn ? { maxTriggersPerTurn: 1 } : {}),
            ...(input.maxTriggersPerTurn !== undefined
                ? { maxTriggersPerTurn: input.maxTriggersPerTurn }
                : {}),
            ...(oncePerTurnAction !== undefined ? { oncePerTurnAction } : {}),
            ...(fromGraveyard ? { zone: "graveyard" as const } : {}),
            ...(input.untilEndOfTurn === true
                ? { untilEndOfTurn: true as const }
                : {}),
            // CR 113.6b — "while it's exiled" is the zone it functions from.
            ...(input.head.kind === "counter-removed" &&
            input.head.fromExile === true
                ? { zone: "exile" as const }
                : {}),
            ...(resolvesIfTargetsIllegal
                ? { resolvesIfTargetsIllegal: true as const }
                : {}),
            ...(declared.targetRequirement !== undefined
                ? { targetRequirement: declared.targetRequirement }
                : {}),
            ...(declared.additionalTargetRequirements !== undefined
                ? {
                      additionalTargetRequirements:
                          declared.additionalTargetRequirements,
                  }
                : {}),
            effects:
                condition?.kind === "kicker-paid" ||
                condition?.kind === "spell-kicked"
                    ? // CR 603.4 — the load-bearing resolution-time gate, which
                      // also covers an ability COPY (CR 707.10) that never
                      // re-ran the check-time condition.
                      [
                          {
                              op: "if",
                              predicate: {
                                  left:
                                      condition.kind === "kicker-paid"
                                          ? {
                                                additionalCostPaid:
                                                    condition.kickerId,
                                            }
                                          : { kickerCount: true },
                                  op: "ge",
                                  right: 1,
                              },
                              then: ops,
                          },
                      ]
                    : (exempted ?? ops),
        },
    };
}

registerTriggeredAbilityLowerer(lowerTriggeredAbility);
