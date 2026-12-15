/**
 * CR 603.4 — "if you haven't added mana with this ability this turn": an
 * intervening if over MANA ADDED, never over how often the ability triggered.
 * A resolution that adds nothing (an X of 0, a declined "may", a removed
 * trigger) leaves the condition true, so the ability triggers again later in
 * the turn.
 *
 * The record lives on the source permanent
 * (`CardInstanceState.manaAddedByAbilitiesThisTurn`, keyed by ability id), so
 * each object carrying the ability has its own, and is cleared at the turn
 * boundary (`resetPerTurnCounters`) and on any zone change (a new object,
 * CR 400.7). The resolving trigger's mana primitives write it; the compiled
 * condition reads it off `self`.
 */
import { findPermanent } from "./lookup";
import type { CardManaCost, PermanentView } from "../cards/types";
import type { GameState, StackItem } from "./state/declarations";

/** CR 603.4 — true when `abilityId` of `self` has added mana this turn. */
export function manaAddedByAbilityThisTurn(
    self: PermanentView,
    abilityId: string
): boolean {
    return self.manaAddedByAbilitiesThisTurn?.includes(abilityId) === true;
}

/** CR 603.4 — records that the resolving triggered ability `item` added mana,
 *  when `produced` holds at least one mana. A no-op for any other stack item,
 *  and for a source no longer on the battlefield (the object the record
 *  belonged to is gone, CR 400.7). Idempotent: an ability that adds mana twice
 *  in one resolution, or resumes, records once. */
export function noteManaAddedByAbility(
    state: GameState,
    item: StackItem,
    produced: CardManaCost
): void {
    if (!addsAnyMana(produced)) return;
    const abilityId = item.triggeredAbilityId;
    const sourceId = item.triggerSourceId;
    if (abilityId === undefined || sourceId === undefined) return;
    const source = findPermanent(state, sourceId);
    if (source === undefined) return;
    const added = source.manaAddedByAbilitiesThisTurn ?? [];
    if (added.includes(abilityId)) return;
    source.manaAddedByAbilitiesThisTurn = [...added, abilityId];
}

/** At least one mana among `produced`'s colour amounts (the `X` / `xFactor`
 *  bookkeeping keys are no mana, CR 107.3). */
function addsAnyMana(produced: CardManaCost): boolean {
    const entries = Object.entries(produced);
    for (let i = 0; i < entries.length; i++) {
        const [color, amount] = entries[i];
        if (color === "X" || color === "xFactor") continue;
        if (typeof amount === "number" && amount > 0) return true;
    }
    return false;
}
