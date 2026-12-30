import type { CardInstance } from "~/types/game";
import type { StaticBoardState } from "~/lib/static-game-context";

/**
 * The distinct `sourcePrintId`s a read-only position carries: the printings its
 * tokens (and token-making stack items) were created from. Fed to the Token
 * Print query so a static board resolves the same art the live board does.
 * Every zone is walked, since a token's art can show in a pile or a stack tile.
 */
export function positionSourcePrintIds(state: StaticBoardState): string[] {
    const ids = new Set<string>();
    const add = (card: CardInstance | null | undefined) => {
        if (card?.sourcePrintId) ids.add(card.sourcePrintId);
    };
    for (const p of state.players) {
        for (const c of p.battlefield) add(c);
        for (const c of p.graveyard) add(c);
        for (const c of p.exile) add(c);
        for (const c of p.hand) add(c);
    }
    for (const c of state.stack ?? []) add(c);
    for (const group of state.phasedOut ?? []) {
        for (const c of group.cards) add(c);
    }
    return [...ids];
}
