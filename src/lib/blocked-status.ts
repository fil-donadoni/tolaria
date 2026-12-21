import { tryGetDefinition } from "@convex/cards";
import { blockedAttackersWithoutBlocker } from "@convex/gre/combat";
import type { Combat, Player } from "~/types/game";
import { displayCardId } from "~/lib/card-utils";

/** CR 509.1h — "A creature remains blocked even if all the creatures blocking
 *  it are removed from combat." (issue #13826) The line that says an attacker
 *  is blocked when no blocker is left in combat to draw an arrow to it, naming
 *  the blockers that left the battlefield where a public zone (graveyard,
 *  exile) still shows them. Null for every other card: an attacker with a
 *  live blocker reads as blocked from its arrow.
 *
 *  Asks the engine's own question (`blockedAttackersWithoutBlocker`, ADR 0074)
 *  of the projected combat, so the board and the Judge's text cannot disagree
 *  about which attacker is blocked. Every surface renders this string
 *  verbatim. */
export function blockedWithoutBlockerLabel(
    cardId: string,
    combat: Combat | undefined,
    allPlayers: readonly Player[]
): string | null {
    const departed = blockedAttackersWithoutBlocker(combat).get(cardId);
    if (!departed) return null;
    if (departed.length === 0) {
        return "Blocked — its blockers were removed from combat";
    }
    const names = departed.map((id) => departedName(id, allPlayers));
    const noun = departed.length === 1 ? "blocker" : "blockers";
    return names.every((n): n is string => n !== null)
        ? `Blocked — its ${noun}, ${names.join(" and ")}, left the battlefield`
        : `Blocked — its ${noun} left the battlefield`;
}

/** The name of a card that left the battlefield, from the public zone it sits
 *  in now, or null when no public zone shows it. */
function departedName(
    id: string,
    allPlayers: readonly Player[]
): string | null {
    for (const player of allPlayers) {
        const card = [...player.graveyard, ...player.exile].find(
            (c) => c.id === id
        );
        if (card) return tryGetDefinition(displayCardId(card))?.name ?? null;
    }
    return null;
}
