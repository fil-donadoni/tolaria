// A card WAITING in exile on its own payoff (issue #9728).
//
// CR 113.6b — an ability that states the zone it functions in functions only
// from there: a triggered ability with `zone: "exile"` is scanned in its
// owner's exile (`collectTriggers`). A spell that puts ITSELF there with
// counters (CR 122.1, `exileSelf { withCounters }`) and ticks one off at each
// of its owner's upkeeps is not a spent card: it is a payoff scheduled as many
// upkeeps out as its counter load. Read Op by Op, the cast is an `exileSelf`
// (a small downside) and the payoff a trigger beyond any search horizon, so
// the cast read as mana spent for nothing — and the dominance probe pruned it
// before the search saw it, the card in exile forgiven as the spent spell.
//
// Two readers, one shape, never a card:
//
//   * `functionsInExile` — the dominance probe's (`dominance.ts`): a cast
//     card that lands in exile where an ability of its own functions has not
//     been spent, so the cast is never a no-op.
//   * `exileWaitingReturns` — the evaluator's (`evaluate.ts`): which cards
//     the payoff will put onto the battlefield, under whom, after how many of
//     the owner's upkeeps. A symmetric payoff ("each player returns all
//     creature cards from their graveyard") is credited to each card's owner,
//     so it is signed by the board it will meet: worth casting when the
//     caster's graveyard holds more than the opponent's, a gift otherwise.
//
// Fail closed in every clause, so an unread shape keeps today's price:
// only an upkeep trigger of the owner's own (a `"your"`-scope phase head; a card in
// exile has no controller, so its owner controls the trigger, CR 113.8), paced by
// a literal counter removal off its own source, whose payoff is the arm of a
// top-level `if` read on that counter running out; in the payoff, only a
// `forEach` over every graveyard filtered by card type alone, whose one body
// Op returns `$each` to the battlefield under its owner's control.

import type { ExpandedCardDefinition, EffectOp } from "../../cards/types";
import { tryGetDefinition } from "../../cards";
import { isFaceDownExile } from "../faceDown";
import type { CardInstanceState, GameState } from "../state";
import { phaseHeadOf } from "./triggerHead";

type TriggerOf = NonNullable<
    ExpandedCardDefinition["triggeredAbilities"]
>[number];

/** CR 113.6b — the triggered abilities of `def` that function while the card
 *  is in exile (`zone: "exile"`). */
function exileFunctioningTriggers(
    def: ExpandedCardDefinition | null | undefined
): TriggerOf[] {
    return (def?.triggeredAbilities ?? []).filter((a) => a.zone === "exile");
}

/** True when `card`, sitting in exile, carries an ability of its own that
 *  functions there (CR 113.6b): it is a live object waiting on that ability,
 *  not a spent spell. A face-down exiled card has no abilities (CR 406.3a). */
export function functionsInExile(card: CardInstanceState): boolean {
    if (isFaceDownExile(card)) return false;
    const def = tryGetDefinition(String(card.card.id ?? ""));
    return exileFunctioningTriggers(def).length > 0;
}

/** One card an exile-waiting payoff puts onto the battlefield: the card, the
 *  player it enters under, and how many of the waiting card's owner's
 *  upkeeps pass before it does (at least 1). */
export type ExileWaitingReturn = {
    card: CardInstanceState;
    to: string;
    wait: number;
};

type CounterRemoval = Extract<EffectOp, { op: "counters" }>;
type IfOp = Extract<EffectOp, { op: "if" }>;
type ForEachOp = Extract<EffectOp, { op: "forEach" }>;

function isSourceRef(target: unknown): boolean {
    return (
        typeof target === "object" &&
        target !== null &&
        "ref" in target &&
        (target as { ref: unknown }).ref === "$source"
    );
}

/** The literal counter removal off `$source` that paces `script`, or
 *  `undefined`. */
function pacingRemoval(
    script: readonly EffectOp[]
): { counter: string; count: number } | undefined {
    for (let i = 0; i < script.length; i++) {
        const op = script[i] as CounterRemoval;
        if (op.op !== "counters") continue;
        const r = op as unknown as {
            action?: string;
            counter?: unknown;
            target?: unknown;
            count?: unknown;
        };
        if (r.action !== "remove") continue;
        if (typeof r.counter !== "string") continue;
        if (!isSourceRef(r.target)) continue;
        const count = r.count === undefined ? 1 : r.count;
        if (typeof count !== "number" || count < 1) return undefined;
        return { counter: r.counter, count };
    }
    return undefined;
}

/** The `then` arm of the top-level `if` that reads `counter` on `$source`
 *  running out ("if there are no more … counters on it": fewer than one). */
function payoffArm(
    script: readonly EffectOp[],
    counter: string
): readonly EffectOp[] | undefined {
    for (let i = 0; i < script.length; i++) {
        const op = script[i] as IfOp;
        if (op.op !== "if") continue;
        const p = (op as unknown as { predicate?: unknown }).predicate as
            | {
                  left?: { counters?: { of?: unknown; type?: unknown } };
                  op?: unknown;
                  right?: unknown;
              }
            | undefined;
        const read = p?.left?.counters;
        if (!read || read.type !== counter || !isSourceRef(read.of)) continue;
        if (p.op !== "lt" || p.right !== 1) continue;
        return (op as unknown as { then?: EffectOp[] }).then;
    }
    return undefined;
}

/** The card types a graveyard sweep's filter names, when it names nothing
 *  else; `undefined` for any other filter. */
function typeOnlyFilter(filter: unknown): string[] | undefined {
    if (filter === undefined) return [];
    if (typeof filter !== "object" || filter === null) return undefined;
    const keys = Object.keys(filter);
    if (keys.length !== 1 || keys[0] !== "type") return undefined;
    const type = (filter as { type: unknown }).type;
    if (typeof type === "string") return [type];
    if (Array.isArray(type) && type.every((t) => typeof t === "string")) {
        return type as string[];
    }
    return undefined;
}

/** True for a body that returns `$each` to the battlefield under its owner's
 *  control and does nothing else. */
function returnsEachToBattlefield(body: readonly EffectOp[]): boolean {
    if (body.length !== 1) return false;
    const op = body[0] as unknown as {
        op?: string;
        target?: unknown;
        to?: unknown;
        controller?: unknown;
    };
    return (
        op.op === "moveZone" &&
        op.to === "battlefield" &&
        op.controller === undefined &&
        typeof op.target === "object" &&
        op.target !== null &&
        (op.target as { ref?: unknown }).ref === "$each"
    );
}

/** The card types each every-graveyard return sweep of `arm` takes. */
function graveyardReturnSweeps(arm: readonly EffectOp[]): string[][] {
    const out: string[][] = [];
    for (let i = 0; i < arm.length; i++) {
        const op = arm[i] as ForEachOp;
        if (op.op !== "forEach") continue;
        const select = (op as unknown as { select?: Record<string, unknown> })
            .select;
        if (!select || select.set !== "graveyard") continue;
        if (select.controller !== undefined) continue;
        const types = typeOnlyFilter(select.filter);
        if (!types) continue;
        if (!returnsEachToBattlefield(op.effects)) continue;
        out.push(types);
    }
    return out;
}

/** Every card an exile-waiting payoff will return to the battlefield, read
 *  off the board as it stands now (see the module header). A waiting card
 *  with no counter left never fires again (its intervening-if, CR 603.4) and
 *  returns nothing. */
export function exileWaitingReturns(state: GameState): ExileWaitingReturn[] {
    const out: ExileWaitingReturn[] = [];
    const seen = new Set<string>();
    const players = state.players;
    for (let p = 0; p < players.length; p++) {
        const exile = players[p].exile;
        for (let e = 0; e < exile.length; e++) {
            const waiting = exile[e];
            if (isFaceDownExile(waiting)) continue;
            const def = tryGetDefinition(String(waiting.card.id ?? ""));
            const triggers = exileFunctioningTriggers(def);
            for (let t = 0; t < triggers.length; t++) {
                const ability = triggers[t];
                if (ability.event !== "PHASE_BEGIN") continue;
                const phaseHead = phaseHeadOf(ability);
                if (phaseHead?.scope !== "your") continue;
                if (phaseHead.step !== "UPKEEP") continue;
                const script = ability.effects;
                if (!script) continue;
                const pace = pacingRemoval(script);
                if (!pace) continue;
                const have = waiting.counters?.[pace.counter] ?? 0;
                if (have < 1) continue;
                const arm = payoffArm(script, pace.counter);
                if (!arm) continue;
                const wait = Math.ceil(have / pace.count);
                const sweeps = graveyardReturnSweeps(arm);
                for (let s = 0; s < sweeps.length; s++) {
                    pushSweepMembers(state, sweeps[s], wait, seen, out);
                }
            }
        }
    }
    return out;
}

/** Every graveyard card of one of `types` (any card for an empty list). Each
 *  player returns the cards from their own graveyard, so each enters under
 *  its owner's control (CR 110.2a). */
function pushSweepMembers(
    state: GameState,
    types: readonly string[],
    wait: number,
    seen: Set<string>,
    out: ExileWaitingReturn[]
): void {
    const players = state.players;
    for (let p = 0; p < players.length; p++) {
        const graveyard = players[p].graveyard;
        for (let g = 0; g < graveyard.length; g++) {
            const card = graveyard[g];
            if (seen.has(card.id)) continue;
            if (
                types.length > 0 &&
                !types.some((t) =>
                    (card.types as readonly string[]).includes(t)
                )
            )
                continue;
            seen.add(card.id);
            out.push({ card, to: card.ownerId, wait });
        }
    }
}
