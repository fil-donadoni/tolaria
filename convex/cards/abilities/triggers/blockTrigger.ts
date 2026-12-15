// `blockTrigger` — the factory for the three block heads (CR 509.3):
// "whenever <subject> blocks", "whenever <subject> becomes blocked" and
// "whenever <subject> blocks or becomes blocked", each optionally with the
// object "a creature" ("blocks A CREATURE", "becomes blocked BY A CREATURE").
//
// ── Which event each reading listens to ────────────────────────────────────
//
// The engine states the block graph three ways at the same point
// (`emitBlockersConfirmedEvents`, `gre/phases.ts`), and each CR 509.3 trigger
// condition is exactly one of them:
//
//   * CR 509.3a — "Whenever [a creature] blocks" triggers "only once each
//     combat for that creature, even if it blocks multiple creatures":
//     `BLOCKER_DECLARED`, one event per blocking creature.
//   * CR 509.3b — "Whenever [a creature] blocks a creature" triggers "once for
//     each attacking creature the creature with the ability blocks":
//     `BLOCKERS_CONFIRMED`, one event per attacker/blocker pair, read from the
//     blocker's side.
//   * CR 509.3c — "Whenever [a creature] becomes blocked" triggers "only once
//     each combat for that creature, even if it's blocked by multiple
//     creatures": `ATTACKER_BLOCKED`, one event per blocked attacker.
//   * CR 509.3d — "Whenever [a creature] becomes blocked by a creature"
//     triggers "once for each creature that blocks the specified creature":
//     `BLOCKERS_CONFIRMED`, read from the attacker's side.
//
// "blocks or becomes blocked" is ONE Oracle line, so it is ONE
// `TriggeredAbility` (CR 603.2): an array `event` over the two per-creature
// events, or the pair event read from either side.
//
// ── Scope and filter ───────────────────────────────────────────────────────
//
// The subject — "this creature", "a creature you control", "enchanted
// creature", "a Goblin" — is the shared `PermanentScope` plus a
// `PermanentFilter`, tested against the creature on the subject's side of the
// event. CR 509.3f: a characteristic in the trigger condition is read "at the
// point blockers are declared" / "at the point it becomes a blocked
// creature", which is what the event's type-line snapshot is; the filter
// reads that snapshot and nothing live.
//
// The object of a pair reading — "blocks a WHITE creature", "becomes blocked
// by a WALL", "blocks or becomes blocked by a creature with TOUGHNESS 3 OR
// LESS" (CR 509.3b / 509.3d) — is `objectFilter`, tested against the
// creature on the OTHER side of the pair, as the pair event snapshotted it
// (its type line, its colours and its toughness).
//
// The pair reading of "blocks or becomes blocked by a creature" fires ONCE per
// pair even when both creatures of the pair fit the subject: an ability
// triggers once each time its trigger event occurs (CR 603.2c). For the
// source itself, and for any subject one player controls, the two sides can
// never both fit.

import type {
    CardType,
    Color,
    EffectOp,
    GameEvent,
    GameEventType,
    PermanentView,
    TargetRequirement,
    TriggeredAbility,
    TriggerStateView,
} from "../../types";
import { matchesPermanentFilter, type PermanentFilter } from "../../filters";
import {
    matchesPermanentScope,
    type PermanentScope,
    withTriggerGate,
} from "./shared";

/** Which side of the block the subject is on: the blocker (CR 509.3a/b),
 *  the blocked attacker (CR 509.3c/d), or either (one line over both). */
export type BlockSide = "blocker" | "attacker" | "either";

export interface BlockTriggerArgs {
    /** Stable id on the source `CardDefinition`'s `triggeredAbilities[]`. */
    id: string;
    /** Oracle text shown on the stack / in the inspector. */
    oracleText: string;
    /** The verb: "blocks", "becomes blocked", or "blocks or becomes blocked". */
    side: BlockSide;
    /** Source-relative scope (CR 109.2) of the subject creature. Absent is the
     *  source itself. */
    scope?: PermanentScope;
    /** CR 509.3f — the subject's characteristics as the block is declared. */
    filter?: PermanentFilter;
    /** CR 509.3b / 509.3d — the object "a creature": one firing per creature
     *  on the other side of the block, instead of one per subject creature. */
    perPair?: true;
    /** CR 509.3b / 509.3d — the object's characteristics ("becomes blocked by
     *  a GREEN creature"): the creature on the other side of the pair. Only
     *  `perPair`'s event names both sides; off a pair the filter fails
     *  closed and the ability never fires. */
    objectFilter?: PermanentFilter;
    /** CR 603.2c — "blocks or becomes blocked by ONE OR MORE creatures": the
     *  pairs one block declaration confirms fire the ability once, not once
     *  per pair (`TriggeredAbility.oncePerEventBatch`). */
    oncePerEventBatch?: true;
    /** CR 603.4 check-time predicate, evaluated after scope and filter pass. */
    condition?: (
        event: GameEvent,
        self: PermanentView,
        state?: TriggerStateView
    ) => boolean;
    /** CR 603.4 intervening-if predicate, re-evaluated at resolution. */
    interveningIf?: (
        event: GameEvent,
        self: PermanentView,
        state?: TriggerStateView
    ) => boolean;
    /** CR 603.3d — targets announced as the trigger goes on the stack. */
    targetRequirement?: TargetRequirement;
    /** ADR 0045 — the resolution body. */
    effects: EffectOp[];
}

/** One creature of the block as the event snapshotted it (CR 509.3f). */
interface BlockCombatant {
    readonly instanceId: string;
    readonly controllerId: string;
    readonly types: ReadonlyArray<CardType>;
    readonly subtypes: ReadonlyArray<string>;
}

/** The engine events a reading listens to (see the header). */
function blockEvents(
    side: BlockSide,
    perPair: boolean
): GameEventType | GameEventType[] {
    if (perPair) return "BLOCKERS_CONFIRMED";
    if (side === "blocker") return "BLOCKER_DECLARED";
    if (side === "attacker") return "ATTACKER_BLOCKED";
    return ["BLOCKER_DECLARED", "ATTACKER_BLOCKED"];
}

/** The creatures of `event` on the subject's side, or none when the event is
 *  not one this reading listens to. The ONE place the three event shapes are
 *  read, so `matches` and `interveningIf` cannot disagree. */
function subjectCombatants(
    event: GameEvent,
    side: BlockSide,
    perPair: boolean
): BlockCombatant[] {
    const blocker = side !== "attacker";
    const attacker = side !== "blocker";
    if (perPair) {
        if (event.type !== "BLOCKERS_CONFIRMED") return [];
        const out: BlockCombatant[] = [];
        if (blocker)
            out.push({
                instanceId: event.blockerId,
                controllerId: event.blockerControllerId,
                types: event.blockerTypes,
                subtypes: event.blockerSubtypes,
            });
        if (attacker)
            out.push({
                instanceId: event.attackerId,
                controllerId: event.attackerControllerId,
                types: event.attackerTypes,
                subtypes: event.attackerSubtypes,
            });
        return out;
    }
    if (blocker && event.type === "BLOCKER_DECLARED")
        return [
            {
                instanceId: event.blockerId,
                controllerId: event.blockerControllerId,
                types: event.blockerTypes,
                subtypes: event.blockerSubtypes,
            },
        ];
    if (attacker && event.type === "ATTACKER_BLOCKED")
        return [
            {
                instanceId: event.attackerId,
                controllerId: event.attackerControllerId,
                types: event.attackerTypes,
                subtypes: event.attackerSubtypes,
            },
        ];
    return [];
}

/** The pair's object as the event snapshotted it: the type line, plus the
 *  colours and toughness only the pair event carries. */
interface PairObject extends BlockCombatant {
    readonly colors?: ReadonlyArray<Color>;
    readonly toughness?: number;
}

/** CR 509.3b / 509.3d — the creature on the other side of a pair from the
 *  subject `instanceId`, as the pair event snapshotted it. */
function pairObject(event: GameEvent, subjectId: string): PairObject | null {
    if (event.type !== "BLOCKERS_CONFIRMED") return null;
    return subjectId === event.attackerId
        ? {
              instanceId: event.blockerId,
              controllerId: event.blockerControllerId,
              types: event.blockerTypes,
              subtypes: event.blockerSubtypes,
              colors: event.blockerColors,
              toughness: event.blockerToughness,
          }
        : {
              instanceId: event.attackerId,
              controllerId: event.attackerControllerId,
              types: event.attackerTypes,
              subtypes: event.attackerSubtypes,
              colors: event.attackerColors,
              toughness: event.attackerToughness,
          };
}

/** True when the pair's object (the creature opposite `subject`) passes
 *  `objectFilter`; no filter, nothing to test. */
function objectPasses(
    event: GameEvent,
    subject: BlockCombatant,
    args: BlockTriggerArgs,
    self: PermanentView
): boolean {
    if (args.objectFilter === undefined) return true;
    const object = pairObject(event, subject.instanceId);
    if (object === null) return false;
    return matchesPermanentFilter(
        {
            id: object.instanceId,
            types: object.types,
            subtypes: object.subtypes,
            staticAbilities: [],
            controllerId: object.controllerId,
            ...(object.colors !== undefined
                ? { colors: [...object.colors] }
                : {}),
            // CR 208.1 — absent, a toughness bound fails closed.
            ...(object.toughness !== undefined
                ? { toughness: object.toughness }
                : {}),
        },
        args.objectFilter,
        { selfInstanceId: self.id, selfControllerId: self.controllerId }
    );
}

/** True when `combatant` is the subject: in scope, and through the filter. */
function isSubject(
    combatant: BlockCombatant,
    args: BlockTriggerArgs,
    self: PermanentView
): boolean {
    if (!matchesPermanentScope(args.scope ?? "self", combatant, self))
        return false;
    if (args.filter === undefined) return true;
    return matchesPermanentFilter(
        {
            id: combatant.instanceId,
            types: combatant.types,
            subtypes: combatant.subtypes,
            staticAbilities: [],
            controllerId: combatant.controllerId,
        },
        args.filter,
        { selfInstanceId: self.id, selfControllerId: self.controllerId }
    );
}

/** Builds the CR 509.3 "blocks" / "becomes blocked" triggered ability. */
export function blockTrigger(args: BlockTriggerArgs): TriggeredAbility {
    const perPair = args.perPair === true;
    const fires = (event: GameEvent, self: PermanentView): boolean =>
        subjectCombatants(event, args.side, perPair).some(
            (c) =>
                isSubject(c, args, self) && objectPasses(event, c, args, self)
        );
    const ability: TriggeredAbility = {
        id: args.id,
        oracleText: args.oracleText,
        event: blockEvents(args.side, perPair),
        ...(args.targetRequirement
            ? { targetRequirement: args.targetRequirement }
            : {}),
        matches: (event, self, state) => {
            if (!fires(event, self)) return false;
            return args.condition ? args.condition(event, self, state) : true;
        },
        ...(args.oncePerEventBatch === true ? { oncePerEventBatch: true } : {}),
        effects: args.effects,
    };
    if (args.interveningIf) {
        const cb = args.interveningIf;
        ability.interveningIf = (event, self, state) =>
            subjectCombatants(event, args.side, perPair).length > 0 &&
            cb(event, self, state);
    }
    return withTriggerGate(ability, args);
}
