// The board reading of an `if` predicate for a card still in hand. The
// condition is checked when its instruction is followed (CR 608.2c); the hand
// term's lens (`ai/latentBoard.ts`) asks it, and `valueOp`'s `if`
// (`ai/opValuers.ts`) prices a `then` branch whose condition reads false at
// nothing. Without a board the `if` keeps its context-free reading, the
// `then` branch at full value.
//
// The board asked is the one the card leaves behind once cast: a permanent
// card on its caster's battlefield (CR 603.6a — its enters ability triggers
// once it is on the battlefield), any card off its caster's hand. What the
// card's own script does BEFORE the check (lands it fetches, tokens an
// earlier clause makes) is not read: the reading is the board as it stands.
//
// Only a comparison of operands the board answers exactly is read — a
// literal, a life total, an unfiltered zone size, a battlefield count whose
// filter maps onto `PermanentFilter` (`sweepPermanentFilter`). Anything else
// (a binding, a pick, a target, a per-turn tally) is `undefined`: the
// condition is not discounted blindly (see `UNDECIDABLE_GATE_WEIGHT`,
// `ai/cardScriptValue.ts`).

import {
    boardConditionHolds,
    type TriggerCondition,
} from "../../cards/compiledTriggers";
import { matchesPermanentFilter } from "../../cards/filters";
import { isPermanentTypeLine } from "../../cards/modalDfc";
import type {
    CardDefinition,
    EffectComparisonOp,
    EffectCountSpec,
    EffectPlayerRef,
    EffectPredicate,
} from "../../cards/types";
import { effectivePermanentView } from "../permanentView";
import { liveSupertypesOf } from "../snow";
import type { CardInstanceState, GameState, PlayerState } from "../state";
import {
    UNREADABLE_SWEEP_FILTER,
    sweepPermanentFilter,
    withCardEntered,
} from "./latentBoard";

/** The `EffectCountSpec` keys the reader answers exactly. */
const READABLE_COUNT_KEYS: ReadonlySet<string> = new Set([
    "zone",
    "controller",
    "filter",
    "times",
]);

/** A reader of `if` predicates for `card`, held in `casterId`'s hand, on
 *  `state`. The cast board is built on the first question and kept. */
export function heldPredicateReader(
    state: GameState,
    casterId: string,
    card: CardInstanceState,
    def: CardDefinition
): (predicate: EffectPredicate) => boolean | undefined {
    let board: GameState | undefined;
    return (predicate) => {
        if (!("left" in predicate)) return undefined;
        board ??= castBoard(state, casterId, card, def);
        const left = operand(board, casterId, predicate.left);
        if (left === undefined) return undefined;
        const right = operand(board, casterId, predicate.right);
        if (right === undefined) return undefined;
        return compare(left, predicate.op, right);
    };
}

/** A reader of CR 603.4 intervening-if conditions on `card`'s own enters
 *  abilities, held in `casterId`'s hand, on `state`. The condition is checked
 *  as the permanent enters (CR 603.6a), so it is read on the board with the
 *  card on its caster's battlefield, the card itself the ability's source.
 *  `undefined` for a condition the board does not answer
 *  (`boardConditionHolds`) and for a card that never enters. */
export function heldEntryConditionReader(
    state: GameState,
    casterId: string,
    card: CardInstanceState,
    def: CardDefinition
): (condition: TriggerCondition) => boolean | undefined {
    let entered: ReturnType<typeof withCardEntered> | undefined;
    return (condition) => {
        if (!isPermanentTypeLine(def.types)) return undefined;
        entered ??= withCardEntered(state, casterId, card);
        return boardConditionHolds(condition, entered.perm, entered.state);
    };
}

/** `state` once `card` is cast: on the battlefield for a permanent card,
 *  out of the hand either way. */
function castBoard(
    state: GameState,
    casterId: string,
    card: CardInstanceState,
    def: CardDefinition
): GameState {
    if (isPermanentTypeLine(def.types)) {
        return withCardEntered(state, casterId, card).state;
    }
    return {
        ...state,
        players: state.players.map((p) =>
            p.id === casterId
                ? { ...p, hand: p.hand.filter((c) => c.id !== card.id) }
                : p
        ),
    };
}

/** One numeric operand off `board`, or `undefined` when the board does not
 *  answer it exactly. */
function operand(
    board: GameState,
    casterId: string,
    value: unknown
): number | undefined {
    if (typeof value === "number") return value;
    if (typeof value !== "object" || value === null) return undefined;
    if ("lifeTotal" in value) {
        const of = (value as { lifeTotal: { of: EffectPlayerRef } }).lifeTotal
            .of;
        return playerOf(board, casterId, of)?.life;
    }
    if ("count" in value) {
        return countOf(
            board,
            casterId,
            (value as { count: EffectCountSpec }).count
        );
    }
    return undefined;
}

function countOf(
    board: GameState,
    casterId: string,
    spec: EffectCountSpec
): number | undefined {
    if (!Object.keys(spec).every((k) => READABLE_COUNT_KEYS.has(k))) {
        return undefined;
    }
    const player = playerOf(board, casterId, spec.controller ?? "controller");
    if (player === undefined) return undefined;
    const times = spec.times ?? 1;
    if (spec.zone !== "battlefield") {
        if (spec.filter !== undefined) return undefined;
        return times * player[spec.zone].length;
    }
    const filter = sweepPermanentFilter(spec.filter);
    if (filter === UNREADABLE_SWEEP_FILTER) return undefined;
    if (filter === undefined) return times * player.battlefield.length;
    let n = 0;
    const permList = player.battlefield;
    for (let i = 0; i < permList.length; i++) {
        const perm = permList[i];
        if (
            matchesPermanentFilter(
                effectivePermanentView(board, perm),
                filter,
                {
                    supertypesOf: liveSupertypesOf,
                }
            )
        ) {
            n++;
        }
    }
    return times * n;
}

/** "controller" is the caster, "opponent" its one opponent; any other ref
 *  names an object or a binding the board does not hold. */
function playerOf(
    board: GameState,
    casterId: string,
    ref: EffectPlayerRef
): PlayerState | undefined {
    if (ref === "controller")
        return board.players.find((p) => p.id === casterId);
    if (ref === "opponent") return board.players.find((p) => p.id !== casterId);
    return undefined;
}

function compare(left: number, op: EffectComparisonOp, right: number): boolean {
    switch (op) {
        case "eq":
            return left === right;
        case "ne":
            return left !== right;
        case "lt":
            return left < right;
        case "le":
            return left <= right;
        case "gt":
            return left > right;
        case "ge":
            return left >= right;
    }
}
