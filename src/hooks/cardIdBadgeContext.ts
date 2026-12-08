import { createContext, useContext } from "react";

/**
 * The permanents whose instance id a read-only board shows (issue #11967).
 *
 * A Playbook position's candidate labels name a permanent that has a
 * same-named one beside it by its id ("Ugin's Labyrinth [127]"), the id the
 * model's text board prints. The owner reading the same position on the real
 * board must find that copy too, so the review board provides the ids
 * (`verdictPositionView`'s `badgedIds`) and each of those permanents shows
 * its id. Empty outside a provider: no game board ever shows an id.
 */
export const CardIdBadgeContext = createContext<ReadonlySet<string>>(new Set());

/** Whether the permanent `cardId` shows its instance id here. */
export function useShowsCardId(cardId: string): boolean {
    return useContext(CardIdBadgeContext).has(cardId);
}
