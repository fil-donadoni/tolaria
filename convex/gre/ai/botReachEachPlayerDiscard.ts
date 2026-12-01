/**
 * Does a spell make EVERY player discard? (CR 701.9a — "each player …
 * discards", a `forEach { set: "players" }` whose body discards from the
 * iterated player, `{ ref: "$each" }`.) Noxious Vapors is the shape: "Each
 * player reveals their hand, chooses one card of each color from it, then
 * discards all other nonland cards" — a `chooseCategorized` whose `sweep`
 * discards.
 *
 * The generated position gives the opponent no hand, so a symmetric discard
 * only ever cost the holder: the card itself plus whatever it held. Passing
 * over it was right, and the card read `never-chosen` — a limit of the
 * harness, not a fact about the Bot. A player casts a symmetric discard when
 * the opponent holds more than they do; the pose gives the opponent the hand
 * of spells a target-aimed discard already gets (`botReach.ts`).
 *
 * Lives beside `botReach.ts` for the same reason as its siblings: it decides
 * what the position CONTAINS, so it is a verdict input and sits inside the Bot
 * hash (`scripts/lib/oracle-bot-reach.ts`).
 */

import type { CardDefinition } from "../../cards/types";
import { etbAbilityScripts } from "./botReachTarget";

/** True when `player` is the `forEach { set: "players" }` iteration variable. */
function isEachPlayer(player: unknown): boolean {
    return (
        player !== null &&
        typeof player === "object" &&
        (player as { ref?: unknown }).ref === "$each"
    );
}

/** A discard Op (or choice) whose discarding player is `$each`. */
function discardsEach(rec: Record<string, unknown>): boolean {
    if (!isEachPlayer(rec.player)) return false;
    if (rec.op === "discard" || rec.op === "discardAtRandom") return true;
    if (rec.op === "choice" && rec.kind === "discard-hand") return true;
    const sweep = rec.sweep as { action?: unknown } | undefined;
    return rec.op === "chooseCategorized" && sweep?.action === "discard";
}

/** A draw whose drawing player is `$each` — the refill of a wheel. */
function drawsEach(rec: Record<string, unknown>): boolean {
    return rec.op === "draw" && isEachPlayer(rec.player);
}

/** Any Op `match` admits inside a `forEach` over the players, at any depth. */
function visit(
    node: unknown,
    overPlayers: boolean,
    match: (rec: Record<string, unknown>) => boolean
): boolean {
    if (Array.isArray(node)) {
        for (let i = 0; i < node.length; i++)
            if (visit(node[i], overPlayers, match)) return true;
        return false;
    }
    if (node === null || typeof node !== "object") return false;
    const rec = node as Record<string, unknown>;
    if (overPlayers && match(rec)) return true;
    const select = rec.select as { set?: unknown } | undefined;
    const inner =
        overPlayers || (rec.op === "forEach" && select?.set === "players");
    const childList = Object.values(rec);
    for (let i = 0; i < childList.length; i++)
        if (visit(childList[i], inner, match)) return true;
    return false;
}

/** True when the spell's script — or its ETB Ability's (CR 603.6a) — makes
 *  every player discard, and no player draws back. A wheel ("each player
 *  discards their hand, then draws seven cards", CR 121.1) refills the hands
 *  it empties: its discard is a refresh, not a loss the opponent's hand pays
 *  for, so the pose leaves it alone. */
export function discardsFromEachPlayer(def: CardDefinition): boolean {
    const scriptList = [def].concat(etbAbilityScripts(def));
    const any = (match: (rec: Record<string, unknown>) => boolean) =>
        scriptList.some(
            (script) =>
                visit(script.effects, false, match) ||
                visit(script.modes, false, match)
        );
    return any(discardsEach) && !any(drawsEach);
}
