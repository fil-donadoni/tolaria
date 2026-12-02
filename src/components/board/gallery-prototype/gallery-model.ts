// PROTOTYPE (throwaway) — card gallery, branch prototype/board-ground.
// Question: a decision the game waits for, among cards that are NOT on the
// battlefield (graveyard, hand, library) needs a gallery of cards. Which shell
// keeps the board readable? Three cases stress it:
//   pick   — exile 2 of 9 from a graveyard
//   order  — scry 3 (top / bottom lanes)
//   search — pick 1 of 40 from a library
import type { CardInstance, Player } from "~/types/game";
import type { GalleryCase } from "../board-ground-prototype/ground-proto-params";

export interface GalleryItem {
    key: string;
    card: CardInstance;
}

export interface GalleryCaseSpec {
    title: string;
    subtitle: string;
    count: number;
    need: number;
    /** the zone the cards come from (variant C anchors to it) */
    zone: "graveyard" | "library";
    lanes?: [string, string];
}

export const CASES: Record<GalleryCase, GalleryCaseSpec> = {
    pick: {
        title: "Exile two cards",
        subtitle: "Additional cost — from your graveyard",
        count: 9,
        need: 2,
        zone: "graveyard",
    },
    order: {
        title: "Scry 3",
        subtitle: "Click a card to move it between top and bottom",
        count: 3,
        need: 0,
        zone: "library",
        lanes: ["Top of library", "Bottom of library"],
    },
    search: {
        title: "Search your library",
        subtitle: "Choose a card",
        count: 40,
        need: 1,
        zone: "library",
    },
};

/** Real card instances from the live game, reused as sample content. */
export function samplePool(players: Player[], count: number): GalleryItem[] {
    const seen = new Set<string>();
    const cards: CardInstance[] = [];
    for (const p of players)
        for (const c of [...p.graveyard, ...p.hand, ...p.battlefield]) {
            if (!c || seen.has(c.card.id)) continue;
            seen.add(c.card.id);
            cards.push(c);
        }
    if (cards.length === 0) return [];
    return Array.from({ length: count }, (_, i) => ({
        key: `g${i}`,
        card: cards[i % cards.length],
    }));
}
