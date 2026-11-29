import type { PendingChoice, PendingChoiceKind } from "~/types/game";

/** The Pending Choice kinds whose answer may name a PLAYER beside (or instead
 *  of) a permanent, picked by clicking the player's nameplate into the same
 *  client buffer the battlefield picks toggle (toggle, then Done). The
 *  players a choice admits ride its `candidatePlayerIds`; the server's submit
 *  validator reads the same list.
 *
 *  - `choose-damage-target` — "any target" mid-resolution (CR 115.4 / 608.2,
 *    Cuombajj Witches).
 *  - `choose-player` — a trigger-time player target (CR 115.1a).
 *  - `choose-aura-host` — an "Enchant player" Aura entering without a fixed
 *    target (CR 303.4).
 *  - `choose-permanents` — "choose any number of permanents and/or players"
 *    (CR 701.34a, proliferate — issue #10532).
 */
export const PLAYER_PICK_KINDS: ReadonlySet<PendingChoiceKind> =
    new Set<PendingChoiceKind>([
        "choose-damage-target",
        "choose-player",
        "choose-aura-host",
        "choose-permanents",
    ]);

/** Whether `viewerId` may pick `targetPlayerId` as (part of) the answer to
 *  `choice`: the choice is owed to the viewer, is a player-admitting kind,
 *  and lists that player in its `candidatePlayerIds` allow-list. */
export function isPlayerPickableForChoice(
    choice: Pick<PendingChoice, "kind" | "playerId" | "candidatePlayerIds">,
    viewerId: string,
    targetPlayerId: string
): boolean {
    return (
        PLAYER_PICK_KINDS.has(choice.kind) &&
        choice.playerId === viewerId &&
        (choice.candidatePlayerIds?.includes(targetPlayerId) ?? false)
    );
}
