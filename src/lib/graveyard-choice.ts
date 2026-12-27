import type { PendingChoice } from "~/types/game";
import { graveyardCardManaValue } from "@convex/gre/collectEvidence";
import { canAddUnderTotalManaValue } from "@convex/gre/totalManaValuePick";

/** Whether a mid-resolution `choose-graveyard-card` choice (CR 608.2) — or a
 *  `may-pay` graveyard-leg pick — is active for `viewer` and picks from
 *  `player`'s graveyard. Mirrors
 *  {@link isSelectableHandChoiceCard} at the pile level: the graveyard is a
 *  public zone, so eligibility per card is the choice's `candidateIds`
 *  allow-list, checked at click time. Used by `PlayerGraveyard` to switch the
 *  pile from `selectTarget` routing to buffered-choice routing. Recall is the
 *  first card to use it ("return a card from your graveyard … for each card
 *  discarded"). */
export function isGraveyardChoiceActive(
    choice: PendingChoice | undefined,
    player: { id: string },
    viewerId: string
): boolean {
    if (!choice) return false;
    // CR 118.3 / 118.12a — a `may-pay` whose GRAVEYARD leg is being paid
    // ("sacrifice it unless you return a basic land card from your graveyard
    // to your hand") picks from the same pile, so it shares the surface.
    // CR 713.8a — `meld-arrange` picks which of a split melded permanent's
    // two cards goes on top, from the same pile.
    if (
        choice.kind !== "choose-graveyard-card" &&
        choice.kind !== "may-pay" &&
        choice.kind !== "meld-arrange"
    )
        return false;
    if (choice.playerId !== viewerId) return false;
    // CR 400.1 — a pick from the hand OR the graveyard is asked in the same
    // pile: its grid shows the chooser's hand beside the graveyard.
    if (choice.zone !== "graveyard" && choice.zone !== "hand-or-graveyard")
        return false;
    // The chooser picks from their OWN graveyard (zoneOwnerId defaults to the
    // chooser). Only that pile becomes selectable.
    const zoneOwner = choice.zoneOwnerId ?? choice.playerId;
    return player.id === zoneOwner;
}

/** The cards a graveyard pick shows in the chooser's pile. A pick spanning every
 *  graveyard (`allControllers`, an as-enters copy of "any creature card in a
 *  graveyard", CR 707.2) still has ONE surface: the chooser's own forced grid,
 *  so that two piles never fight over one modal. A pick from the hand or the
 *  graveyard (CR 400.1) shows the chooser's own hand first, then the pile. */
export function graveyardChoiceCards<C>(
    choice: Pick<PendingChoice, "allControllers" | "zone"> | undefined,
    player: { graveyard: C[]; hand?: readonly (C | null)[] },
    allPlayers: readonly { graveyard: C[] }[]
): C[] {
    if (choice?.zone === "hand-or-graveyard")
        return [
            ...(player.hand ?? []).filter((c): c is C => c !== null),
            ...player.graveyard,
        ];
    return choice?.allControllers
        ? allPlayers.flatMap((p) => p.graveyard)
        : player.graveyard;
}

/** CR 202.3 — may `cardId` join `buffer` under the pick's total-mana-value
 *  cap ("up to two creature cards with total mana value 4 or less")? Always
 *  true for a pick with no cap. The pile's per-card click gate: the graveyard
 *  is public (CR 400.2), so each card is priced off the projected pile by the
 *  same leaf rule the server's submit check applies
 *  (`gre/totalManaValuePick.ts`). */
export function canAddGraveyardPick(
    choice: Pick<PendingChoice, "maxTotalManaValue"> | undefined,
    graveyard: readonly { id: string; card: { id?: string } }[],
    buffer: readonly string[],
    cardId: string
): boolean {
    const cap = choice?.maxTotalManaValue;
    if (cap === undefined) return true;
    const manaValueOf = (id: string): number => {
        const card = graveyard.find((c) => c.id === id);
        return card ? graveyardCardManaValue(card) : 0;
    };
    return canAddUnderTotalManaValue(buffer, cardId, manaValueOf, cap);
}
