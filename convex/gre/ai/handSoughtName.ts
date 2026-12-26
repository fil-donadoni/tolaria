// Where a mid-resolution card name is SOUGHT, read off the resolving object's
// own Effect Script (issue #9551).
//
// CR 201.4 — an effect that has a player choose a card name then looks for
// cards with that name somewhere; WHERE decides which names are worth naming.
// A `name-card` PendingChoice says so explicitly only for a name sought in the
// chooser's own library (`nameSoughtIn`, raised by an imperative `resolve()`).
// A DSL script needs no declaration: the `nameCard` Op binds the chosen name
// (its `bind` IS the choice's `choiceId`), and a later Op reads that binding
// back through its card filter's bare `{ ref }`. When that Op is a `discard`
// (CR 701.9 — a discard is always from a hand), the name is sought in the
// hand of the player the discard names — "Target player reveals their hand
// and discards all cards with that name" (CR 701.20a, the reveal). When it is
// a `digMatchingToHand` — "reveal the top four cards of your library, put all
// cards with the chosen name into your hand and the rest into your graveyard"
// — the name is sought in the library of the player the dig names.
//
// Reads only public information — the object on the stack, its announced
// targets — so the client-side `searchable` gate (`src/lib/ai/bot-view.ts`)
// and the search agree on the projected and the full state alike.

import { choiceStackItem } from "../choiceStackItem";
import type { EffectOp } from "../../cards/types";
import type { StackItem } from "../state";
import type { PendingChoice } from "../state";
import { effectScriptOfStackItem } from "../stackItemScript";
import { childOpArrays } from "./effectOpChildren";

/** The slice of a stack object this read needs — a `StackItem` or its
 *  projected `SlimStackItem` alike. */
export type NameSeekingStackItem = Pick<
    StackItem,
    "id" | "controllerId" | "abilityId" | "triggeredAbilityId" | "targets"
> & { card: { id?: string } | Record<string, unknown> };

/** The board this read needs — a `GameState` or the projected public one. */
export type NameSeekingBoard = {
    stack?: ReadonlyArray<NameSeekingStackItem>;
    players: ReadonlyArray<{ id: string }>;
};

/** Ops whose card filter is applied to a HAND (CR 701.9: a discard is from
 *  its player's hand). */
const HAND_FILTER_OPS: ReadonlySet<EffectOp["op"]> = new Set(["discard"]);

/** Ops whose card filter is applied to the top of a LIBRARY, keeping the
 *  matches in hand. */
const LIBRARY_FILTER_OPS: ReadonlySet<EffectOp["op"]> = new Set([
    "digMatchingToHand",
]);

/** An Op that filters one player's zone by a chosen name. */
type NameSeekingOp = { player?: unknown; look?: unknown };

/** The first Op of `ops` that reads `bind` as a name, anywhere in the
 *  script's nested tree. */
function nameSeekerIn(
    script: readonly EffectOp[],
    bind: string,
    ops: ReadonlySet<EffectOp["op"]>
): NameSeekingOp | undefined {
    for (let i = 0; i < script.length; i++) {
        const op = script[i];
        const record = op as unknown as NameSeekingOp & {
            filter?: { name?: unknown };
        };
        const name = record.filter?.name as { ref?: unknown } | undefined;
        if (
            ops.has(op.op) &&
            typeof name === "object" &&
            name !== null &&
            name.ref === bind
        )
            return record;
        const childList = childOpArrays(op);
        for (let j = 0; j < childList.length; j++) {
            const found = nameSeekerIn(childList[j], bind, ops);
            if (found !== undefined) return found;
        }
    }
    return undefined;
}

/** The resolving object's player ref, resolved against its announced targets
 *  (CR 115.1) and its controller. The two-player `"opponent"` only: with more
 *  seats the ref names no single hand. */
function resolveSeekerPlayer(
    ref: unknown,
    item: NameSeekingStackItem,
    board: NameSeekingBoard
): string | undefined {
    if (ref === "controller") return item.controllerId;
    if (ref === "opponent") {
        const others = board.players.filter((p) => p.id !== item.controllerId);
        return others.length === 1 ? others[0].id : undefined;
    }
    if (typeof ref === "object" && ref !== null && "target" in ref) {
        const slot = (ref as { target: unknown }).target;
        if (typeof slot !== "number") return undefined;
        const target = item.targets?.[slot];
        return target?.type === "player" ? target.id : undefined;
    }
    return undefined;
}

/** The Op of `ops` the resolving script seeks `choice`'s name with, and the
 *  player whose zone it reads. */
function nameSeekerOf(
    choice: PendingChoice,
    board: NameSeekingBoard | undefined,
    ops: ReadonlySet<EffectOp["op"]>
): { playerId: string; op: NameSeekingOp } | undefined {
    if (choice.kind !== "name-card" || choice.nameSoughtIn !== undefined)
        return undefined;
    const item = board?.stack
        ? choiceStackItem({ stack: board.stack }, choice.stackItemId)
        : undefined;
    if (!item || !board) return undefined;
    const script = effectScriptOfStackItem(item);
    if (!script) return undefined;
    const op = nameSeekerIn(script, choice.choiceId, ops);
    if (op === undefined) return undefined;
    const playerId = resolveSeekerPlayer(op.player, item, board);
    return playerId === undefined ? undefined : { playerId, op };
}

/** The player whose HAND a mid-resolution `name-card` choice's name is sought
 *  in, or `undefined` when the resolving script seeks it elsewhere (or nowhere
 *  this read can see: an imperative body, an as-enters name). */
export function nameSoughtInHandOf(
    choice: PendingChoice,
    board: NameSeekingBoard | undefined
): string | undefined {
    return nameSeekerOf(choice, board, HAND_FILTER_OPS)?.playerId;
}

/** How a mid-resolution `name-card` choice's name is sought in the CHOOSER'S
 *  OWN library by a dig of its top cards (issue #14754): `look` is how many,
 *  0 when the script computes it. `undefined` when the name is sought
 *  elsewhere, another player's library included. */
export function nameDugFromOwnLibrary(
    choice: PendingChoice,
    board: NameSeekingBoard | undefined
): { look: number } | undefined {
    const seeker = nameSeekerOf(choice, board, LIBRARY_FILTER_OPS);
    if (seeker === undefined || seeker.playerId !== choice.playerId)
        return undefined;
    const { look } = seeker.op;
    return { look: typeof look === "number" ? look : 0 };
}
