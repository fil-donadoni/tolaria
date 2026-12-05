import type { PendingChoice } from "~/types/game";

/** Whether a mid-resolution `choose-exile-card` choice (CR 608.2 — Dauthi
 *  Voidwalker's sacrifice) is active for `viewer` and picks from `player`'s
 *  exile zone. Mirrors {@link isGraveyardChoiceActive}: the zone is public,
 *  so per-card eligibility is the choice's `candidateIds` allow-list, checked
 *  at click time. The zone owner is usually the OPPONENT of the chooser
 *  (`zoneOwnerId`, resolved server-side to a concrete player id) — only that
 *  player's pile becomes selectable. */
export function isExileChoiceActive(
    choice: PendingChoice | undefined,
    player: { id: string },
    viewerId: string
): boolean {
    if (!choice) return false;
    // CR 712.21b — `meld-arrange` picks which of a split melded permanent's
    // two exiled cards was exiled last, from the same pile.
    if (choice.kind !== "choose-exile-card" && choice.kind !== "meld-arrange")
        return false;
    if (choice.playerId !== viewerId) return false;
    if (choice.zone !== "exile") return false;
    const zoneOwner = choice.zoneOwnerId ?? choice.playerId;
    return player.id === zoneOwner;
}

/** The cards an exile pick shows in its pile. A pick spanning every exile
 *  (`allControllers`, "a creature card exiled with this" whose linked pile
 *  holds cards of two owners, CR 607.2a / issue #11828) still has ONE
 *  surface — the chooser's own forced grid — so that two piles never fight
 *  over one modal; it lists every player's exile, each pile's candidates
 *  clickable through the shared `candidateIds`. Mirrors
 *  `graveyardChoiceCards`. */
export function exileChoiceCards<C>(
    choice: Pick<PendingChoice, "allControllers"> | undefined,
    player: { exile: C[] },
    allPlayers: readonly { exile: C[] }[]
): C[] {
    return choice?.allControllers
        ? allPlayers.flatMap((p) => p.exile)
        : player.exile;
}
