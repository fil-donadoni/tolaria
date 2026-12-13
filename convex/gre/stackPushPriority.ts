// Who holds priority once a player has put a spell or an activated ability on
// the stack — the one placement every mutation-path cast and activation site
// shares.
import { getOpponentId } from "./lookup";
import type { GameState } from "./state";

/** CR 117.3c — the player who cast the spell or activated the ability
 *  receives priority afterward. The engine's convention hands the response
 *  window straight to the opponent (`passCount` 0) and, unless the player
 *  asked to keep priority, parks a single-shot auto-pass that takes their pass
 *  when the window comes back to them.
 *
 *  CR 508.1 / 508.2 — while the active player's attack declaration is still
 *  open, that hand-off is not available: no pass is legal until the
 *  declaration is confirmed (`passPriorityOnState`), and only the active
 *  player holding priority may confirm it (`confirmAttackers`). Handing the
 *  window to the opponent there parks the game — the opponent cannot pass and
 *  the declarer does not hold priority. So the declarer keeps priority with no
 *  auto-pass parked; confirming reopens the round with the object still on
 *  the stack. A non-active player acting there keeps the hand-off, which
 *  already lands on the declarer. */
export function placePriorityAfterStackPush(
    state: GameState,
    playerId: string,
    keepPriority: boolean | undefined
): void {
    state.passCount = 0;
    if (playerId === state.activePlayerId && isAttackDeclarationOpen(state)) {
        state.priorityPlayerId = playerId;
        state.singleShotAutoPass = undefined;
        return;
    }
    state.priorityPlayerId = getOpponentId(state, playerId);
    state.singleShotAutoPass = keepPriority ? undefined : playerId;
}

/** CR 508.1 — the active player is still declaring attackers. */
function isAttackDeclarationOpen(state: GameState): boolean {
    return (
        state.phase === "DECLARE_ATTACKERS" &&
        state.combat !== undefined &&
        !state.combat.confirmed
    );
}
