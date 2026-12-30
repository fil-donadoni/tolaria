import { getEventFieldRow } from "../cards/eventFields";
import type { EffectOp } from "../cards/types";
import { getEffectivePower } from "./layers";
import type { GameEvent, GameState } from "./state";

/** The battlefield permanent a trigger's firing event named, as the prompt of
 *  a `mayPay` and the trigger's stack row show it. */
export type EventSubject = {
    /** The permanent's instance id (the board highlight). */
    instanceId: string;
    /** Its definition id, for the name and image. Absent for a face-down
     *  permanent: the answer reaches both players (CR 406.3). */
    cardId?: string;
};

/** The first `$event.<field>` ref a script names, depth first (ADR 0049). */
export function firstEventObjectRef(node: unknown): string | undefined {
    if (Array.isArray(node)) {
        for (let i = 0; i < node.length; i++) {
            const found = firstEventObjectRef(node[i]);
            if (found !== undefined) return found;
        }
        return undefined;
    }
    if (typeof node !== "object" || node === null) return undefined;
    const ref = (node as { ref?: unknown }).ref;
    if (typeof ref === "string" && ref.startsWith("$event.")) return ref;
    const children = Object.values(node);
    for (let i = 0; i < children.length; i++) {
        const found = firstEventObjectRef(children[i]);
        if (found !== undefined) return found;
    }
    return undefined;
}

/** The permanent `effects` act on through an `$event` object ref, read off
 *  the firing `event`, when it is still on the battlefield (CR 608.2b);
 *  otherwise undefined. */
export function eventSubjectOf(
    state: GameState,
    event: GameEvent,
    sourceId: string,
    effects: readonly EffectOp[]
): EventSubject | undefined {
    const ref = firstEventObjectRef(effects);
    if (ref === undefined) return undefined;
    const row = getEventFieldRow(event.type, ref.slice("$event.".length));
    if (!row || row.family !== "object") return undefined;
    const power = (instanceId: string): number | undefined => {
        for (let i = 0; i < state.players.length; i++) {
            const perm = state.players[i].battlefield.find(
                (c) => c.id === instanceId
            );
            if (perm) return getEffectivePower(state, perm);
        }
        return undefined;
    };
    const id = row.resolve(event, sourceId, power);
    if (id === undefined) return undefined;
    for (let i = 0; i < state.players.length; i++) {
        const perm = state.players[i].battlefield.find((c) => c.id === id);
        if (!perm) continue;
        const cardId = (perm.card as { id?: string }).id;
        return perm.faceDown || cardId === undefined
            ? { instanceId: id }
            : { instanceId: id, cardId };
    }
    return undefined;
}
