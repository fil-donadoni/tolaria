import type { MulliganState, PendingChoice } from "~/types/game";

/** CR 103.5 — every opening hand is drawn as seven cards. */
const STARTING_HAND_SIZE = 7;

/** The hand size a player would be left with after one MORE mulligan
 *  (CR 103.5, London mulligan); negative once no mulligan is possible. */
export function handSizeAfterNextMulligan(mulligansTaken: number): number {
    return STARTING_HAND_SIZE - mulligansTaken - 1;
}

/** What one seat is doing in the pre-game, as the other seat may see it. All
 *  of it is public (CR 103.5 declarations are made openly). */
export function openingHandStatus(
    mulligan: MulliganState,
    seatIndex: number,
    seatId: string,
    pendingChoices: readonly PendingChoice[]
): string {
    const taken = mulligan.mulligansTaken[seatIndex] ?? 0;
    const size = STARTING_HAND_SIZE - taken;
    const kept = taken > 0 ? `Kept ${size}` : "Kept";

    if (mulligan.bottoming) {
        const bottoming = pendingChoices.some(
            (c) => c.kind === "mulligan-bottom" && c.playerId === seatId
        );
        return bottoming ? `${kept}, bottoming cards` : kept;
    }
    if (mulligan.locked[seatIndex]) return kept;

    const declared = mulligan.declarations[seatIndex];
    if (declared === "keep") return kept;
    if (declared === "mull") {
        return `Mulligan to ${handSizeAfterNextMulligan(taken)}`;
    }
    return taken > 0 ? `Mulligan to ${size}, deciding` : "Deciding";
}
