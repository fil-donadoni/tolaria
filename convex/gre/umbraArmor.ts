// Umbra armor (CR 702.89a): "If enchanted permanent would be destroyed, instead
// remove all damage marked on it and destroy this Aura." Each such Aura is a
// candidate of the destroy event's replacement set (`gre/replacements.ts`,
// CR 616.1), applied by `applyUmbraArmor` (state.ts); this module holds the
// readers it needs, free of any engine import.
//
// Read off the Aura's live `staticAbilities`, so a layer-6 grant or removal of
// the keyword is honoured.

import type { CardInstanceState, GameState } from "./state";

/** The keyword as a card's `staticAbilities` carries it (CR 702.89). */
export const UMBRA_ARMOR_KEYWORD = "umbra armor";

/** Every Aura with umbra armor enchanting `enchantedId`, on any player's
 *  battlefield, in player and then battlefield order: an Aura's controller
 *  need not control the permanent it enchants (CR 303.4e). Each one is a
 *  separate replacement effect the enchanted permanent's controller may
 *  choose (CR 616.1). */
export function umbraArmorAurasOf(
    state: GameState,
    enchantedId: string
): CardInstanceState[] {
    const out: CardInstanceState[] = [];
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const cardList = playerList[i].battlefield;
        for (let j = 0; j < cardList.length; j++) {
            const card = cardList[j];
            if (
                card.attachedTo === enchantedId &&
                card.staticAbilities.includes(UMBRA_ARMOR_KEYWORD)
            )
                out.push(card);
        }
    }
    return out;
}

/** Orders a simultaneous destruction's victims so an attached permanent comes
 *  after every unattached one. The engine destroys one id at a time, but the
 *  event is one: an Aura destroyed by the same effect as its host still saves it
 *  (CR 702.89a), which a sequential walk reproduces only by reaching the host
 *  while the Aura is still attached. Stable within each group. */
export function attachmentsLast(
    ids: readonly string[],
    hostOf: (id: string) => string | undefined
): string[] {
    const unattached = ids.filter((id) => hostOf(id) === undefined);
    const attached = ids.filter((id) => hostOf(id) !== undefined);
    return unattached.concat(attached);
}
