// `cardMilledTrigger` — factory for "whenever [you / an opponent / a player]
// mills a <type> card", "whenever one or more <type> cards are milled" and the
// self form "when this card is milled" (CR 701.17a: "For a player to mill a
// number of cards, that player puts that many cards from the top of their
// library into their graveyard.").
//
// `CARD_MILLED` is emitted once per milled card, so the ability fires once
// per card (CR 603.2c) unless `oncePerEventBatch` folds one mill's cards into
// one firing ("one or more"). A mill never crosses owners (CR 701.17a), so the
// milled card's OWNER is the player who milled: the shared `PermanentScope` is
// read against `ownerId` — "yours" is "you mill", "opponents" "an opponent
// mills", "any" "a player mills", "self" the source's own mill. The filter is
// the shared `PermanentFilter`, narrowed to the card types the event
// snapshots (CR 701.17c: the milled card is found in the graveyard it moved
// to); a field the event does not carry is refused at expansion, never
// failed closed.
//
// The self form's source is the milled card: it can only trigger from the
// graveyard it reached (CR 113.6k), so that is the zone it functions from.

import type {
    EffectOp,
    GameEvent,
    PermanentView,
    TriggeredAbility,
    TriggerStateView,
} from "../../types";
import type { PermanentFilter } from "../../filters";
import { matchesPermanentFilter } from "../../filters";
import {
    matchesPermanentScope,
    type PermanentScope,
    withTriggerGate,
} from "./shared";

/** Whose mill fires the ability, read against the milled card's owner
 *  (CR 701.17a + CR 109.5). A milled card is attached to nothing, so the
 *  host scope names no mill. */
export type CardMilledScope = Exclude<PermanentScope, "host">;

/** The `PermanentFilter` fields a `CARD_MILLED` event can answer: the card
 *  types snapshotted at the mill. */
export type CardMilledFilter = Pick<PermanentFilter, "types" | "excludeTypes">;

/** The filter fields {@link CardMilledFilter} admits, for the expander's
 *  refusal of any other. */
export const CARD_MILLED_FILTER_FIELDS: ReadonlySet<string> = new Set([
    "types",
    "excludeTypes",
]);

export interface CardMilledTriggerArgs {
    id: string;
    oracleText: string;
    scope: CardMilledScope;
    /** Optional narrowing of the milled card by its types. */
    filter?: CardMilledFilter;
    /** CR 603.2c — "one or more cards are milled": one firing per batch. */
    oncePerEventBatch?: boolean;
    /** CR 113.6b — the zone a non-self head functions from ("if this card is
     *  in your graveyard"); the self form is always the graveyard. */
    zone?: "graveyard";
    /** CR 603.4 check-time predicate. */
    condition?: (
        event: GameEvent,
        self: PermanentView,
        state?: TriggerStateView
    ) => boolean;
    /** CR 603.4 intervening-if, re-checked as the ability resolves. */
    interveningIf?: (
        event: GameEvent,
        self: PermanentView,
        state?: TriggerStateView
    ) => boolean;
    /** Effect Script (ADR 0045), run with the source's controller and
     *  `$source` bound. */
    effects: EffectOp[];
}

/** Builds a `TriggeredAbility` listening for `CARD_MILLED` (CR 701.17a). */
export function cardMilledTrigger(
    args: CardMilledTriggerArgs
): TriggeredAbility {
    const { condition, interveningIf, filter } = args;
    const zone = args.scope === "self" ? "graveyard" : args.zone;
    const ability: TriggeredAbility = {
        id: args.id,
        oracleText: args.oracleText,
        event: "CARD_MILLED",
        ...(zone !== undefined ? { zone } : {}),
        matches: (event, self, state) =>
            event.type === "CARD_MILLED" &&
            matchesPermanentScope(
                args.scope,
                {
                    instanceId: event.cardInstanceId,
                    controllerId: event.ownerId,
                },
                self
            ) &&
            (filter === undefined ||
                matchesPermanentFilter(
                    {
                        id: event.cardInstanceId,
                        types: event.types ?? [],
                        subtypes: [],
                        staticAbilities: [],
                    },
                    filter
                )) &&
            (condition === undefined || condition(event, self, state)) &&
            (interveningIf === undefined || interveningIf(event, self, state)),
        effects: args.effects,
        ...(args.oncePerEventBatch === true ? { oncePerEventBatch: true } : {}),
    };
    if (interveningIf !== undefined) ability.interveningIf = interveningIf;
    return withTriggerGate(ability, args);
}
