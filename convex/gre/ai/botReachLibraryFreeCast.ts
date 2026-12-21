/**
 * Does a spell take cards off the top of the holder's own library and let the
 * holder cast them free as it resolves ("Exile cards from the top of your
 * library until … You may cast any number of spells from among them without
 * paying their mana costs", CR 608.2g)?
 *
 * Such a spell is worth the spells it finds, and the position's filler library
 * is basic lands: a walk that stops on a nonland card or on a total mana value
 * never stops there, exiles the whole library and casts nothing, so the holder
 * loses to its next draw (CR 704.5b) and passing is right. The card read
 * `never-chosen` — a limit of the harness, not a fact about the Bot. The pose
 * gives it what a draw spell gets, a library holding the drawn spell.
 *
 * The claim is read off the link, not the wording: a `revealUntilMatch` or
 * `exileTopOfLibrary` of the CONTROLLER's library whose binding a free
 * `castDuringResolution` of the same script casts from.
 *
 * Lives beside `botReach.ts` for the same reason as its siblings: it decides
 * what the position CONTAINS, so it is a verdict input and sits inside the Bot
 * hash (`scripts/lib/oracle-bot-reach.ts`).
 */

import type { CardDefinition } from "../../cards/types";

/** Every Op record of a script, at any depth. */
function opsOf(node: unknown): Record<string, unknown>[] {
    if (Array.isArray(node)) return node.flatMap(opsOf);
    if (node === null || typeof node !== "object") return [];
    const record = node as Record<string, unknown>;
    const nested = Object.values(record).flatMap(opsOf);
    return typeof record.op === "string" ? [record, ...nested] : nested;
}

function castsFreeOffLibrary(script: unknown): boolean {
    const ops = opsOf(script);
    const walked = new Set<unknown>();
    for (let i = 0; i < ops.length; i++) {
        const op = ops[i];
        if (op.player !== "controller") continue;
        if (op.op === "revealUntilMatch") walked.add(op.bind);
        if (op.op === "exileTopOfLibrary") walked.add(op.bindAll);
    }
    walked.delete(undefined);
    return ops.some(
        (op) =>
            op.op === "castDuringResolution" &&
            op.free === true &&
            walked.has((op.card as { ref?: unknown } | undefined)?.ref)
    );
}

/** Does the SPELL's own script (its effects or one mode's) cast free the cards
 *  it takes off the top of the holder's library? */
export function freeCastsOffOwnLibrary(def: CardDefinition): boolean {
    return (
        castsFreeOffLibrary(def.effects) ||
        (def.modes ?? []).some((mode) => castsFreeOffLibrary(mode.effects))
    );
}
