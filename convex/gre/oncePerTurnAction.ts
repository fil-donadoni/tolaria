/**
 * CR 603.2h — "Do this only once each turn." A triggered ability carrying the
 * instruction "triggers only if its source's controller has not yet taken the
 * indicated action that turn". The gate is the ACTION, never a trigger count:
 * a declined "you may", a trigger that fizzles, or a trigger still waiting on
 * the stack spends nothing, so the ability keeps triggering until the action
 * is actually taken.
 *
 * The indicated action is the ability's optional instruction, named by
 * `TriggeredAbility.oncePerTurnAction` — the choice id (an Effect Script
 * `mayPay` binding, or the `requestMayPay` choice id of a `resolve()` card)
 * whose "yes" IS taking it. The record lives on the source permanent
 * (`CardInstanceState.actionsTakenThisTurn`, keyed by ability id), so each
 * object carrying the ability has its own action, and is cleared at the turn
 * boundary (`resetPerTurnCounters`) and on any zone change (a new object,
 * CR 400.7).
 */
import { findTriggeredAbility } from "./copy";
import { findPermanent } from "./lookup";
import type { TriggeredAbility } from "../cards/types";
import type {
    CardInstanceState,
    GameState,
    StackItem,
} from "./state/declarations";

/** CR 603.2h — true when `ability` names an indicated action that `source`
 *  has already taken this turn, so the ability does not trigger. False for
 *  every ability without the instruction. */
export function indicatedActionTaken(
    source: CardInstanceState,
    ability: TriggeredAbility
): boolean {
    if (ability.oncePerTurnAction === undefined) return false;
    return source.actionsTakenThisTurn?.includes(ability.id) === true;
}

/** The live source permanent of a resolving trigger whose ability names
 *  `choiceId` as its once-each-turn instruction, or undefined when the
 *  decision is any other one (or the source has left the battlefield). */
function cappedInstructionSource(
    state: GameState,
    item: StackItem,
    choiceId: string
): { source: CardInstanceState; abilityId: string } | undefined {
    const abilityId = item.triggeredAbilityId;
    const sourceId = item.triggerSourceId;
    if (abilityId === undefined || sourceId === undefined) return undefined;
    const ability = findTriggeredAbility(item, abilityId);
    if (ability?.oncePerTurnAction !== choiceId) return undefined;
    const source = findPermanent(state, sourceId);
    return source === undefined ? undefined : { source, abilityId };
}

/** CR 603.2h — the instruction itself: a trigger that went on the stack
 *  before the action was taken (several at once) still resolves, but the
 *  action it offers can no longer be taken this turn. True when the decision
 *  `choiceId` of the resolving `item` must be answered "no". */
export function indicatedActionSpent(
    state: GameState,
    item: StackItem,
    choiceId: string
): boolean {
    const found = cappedInstructionSource(state, item, choiceId);
    return (
        found !== undefined &&
        found.source.actionsTakenThisTurn?.includes(found.abilityId) === true
    );
}

/** CR 603.2h — records that the resolving `item`'s controller took the
 *  indicated action (answered "yes" to `choiceId`). Idempotent: a resumed
 *  resolution replays the stored answer through here again. */
export function noteIndicatedActionTaken(
    state: GameState,
    item: StackItem,
    choiceId: string
): void {
    const found = cappedInstructionSource(state, item, choiceId);
    if (found === undefined) return;
    const taken = found.source.actionsTakenThisTurn ?? [];
    if (taken.includes(found.abilityId)) return;
    found.source.actionsTakenThisTurn = [...taken, found.abilityId];
}
