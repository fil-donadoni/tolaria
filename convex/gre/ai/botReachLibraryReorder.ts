/**
 * Does a spell look at the top of the holder's own library and only put the
 * cards back in an order the holder chooses ("Look at the top five cards of
 * your library, then put them back in any order")?
 *
 * Such a spell is worth the draws it improves, and the position's filler
 * library is basic lands the holder's base cannot cast anything off beyond
 * what it already holds: every order of them is the same draw, so the caster
 * trades the card it holds for nothing and passing is right. The spell read
 * `never-chosen` — a limit of the harness, not a fact about the Bot. The pose
 * gives it what a draw spell gets, a library holding the drawn spell, and the
 * lands that cast that spell: a spell put on top that the holder cannot cast
 * only buries the land drop it would have drawn.
 *
 * Only the reorder of the holder's OWN library where the holder decides (no
 * `chooser`) makes the claim: a scry or surveil that bins
 * cards is already worth its keep-or-bin, and a fateseal decides someone
 * else's draw.
 *
 * Lives beside `botReach.ts` for the same reason as its siblings: it decides
 * what the position CONTAINS, so it is a verdict input and sits inside the Bot
 * hash (`scripts/lib/oracle-bot-reach.ts`).
 */

import type { CardDefinition } from "../../cards/types";

function reordersHolderLibrary(node: unknown): boolean {
    if (Array.isArray(node)) {
        for (let i = 0; i < node.length; i++)
            if (reordersHolderLibrary(node[i])) return true;
        return false;
    }
    if (node === null || typeof node !== "object") return false;
    const rec = node as Record<string, unknown>;
    if (
        rec.op === "scryReorder" &&
        rec.player === "controller" &&
        rec.destination === "none" &&
        rec.chooser === undefined
    )
        return true;
    const values = Object.values(rec);
    for (let i = 0; i < values.length; i++)
        if (reordersHolderLibrary(values[i])) return true;
    return false;
}

/** Does the SPELL's own script (its effects or a mode's) put the top of the
 *  holder's library back in the holder's chosen order? */
export function reordersOwnLibrary(def: CardDefinition): boolean {
    return (
        reordersHolderLibrary(def.effects ?? []) ||
        reordersHolderLibrary(def.modes ?? [])
    );
}
