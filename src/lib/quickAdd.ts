// The deck editor's quick add (issue #15196): "4 lightning bolt", Enter.
import { foldCardName } from "@convex/cards/textNormalize";
import { nameRank, nearName } from "~/lib/cardNameMatch";

/** From how many letters names are looked up. */
export const QUICK_ADD_MIN = 2;
const MOST_COPIES = 60;

export interface QuickAddCard {
    name: string;
    nameFold: string;
    colors: readonly string[];
}

/** A longer number is part of a name: "1996 World Champion". */
export function parseQuickAdd(typed: string): {
    count: number;
    /** As typed, without the count. */
    words: string;
    /** Folded, ready to match. */
    want: string;
} {
    const [, n, words = ""] =
        /^(?:(\d{1,2})x?(?:\s+|$))?(.*)$/i.exec(typed.trimStart()) ?? [];
    const count = Math.min(MOST_COPIES, Number(n ?? 1)) || 1;
    return { count, words: words.trim(), want: foldCardName(words.trim()) };
}

/** The cards whose name answers `want`, the likeliest first: what the deck
 *  already plays, then what its colours can cast. Typos count only when no
 *  name answers the words as typed. */
export function quickAddMatches<T extends QuickAddCard>(
    pool: readonly T[],
    want: string,
    deck: { has: (name: string) => boolean; colors: readonly string[] },
    shown = 8
): T[] {
    if (want.length < QUICK_ADD_MIN) return [];
    let hits = pool.flatMap((card) => {
        const rank = nameRank(card.nameFold, want);
        return rank === null ? [] : [{ card, rank }];
    });
    if (hits.length === 0)
        hits = pool.flatMap((card) => {
            const near = nearName(card.nameFold, want);
            return near ? [{ card, rank: near.edits }] : [];
        });
    const weigh = ({ card, rank }: (typeof hits)[number]) => {
        const castable =
            deck.colors.length === 0 ||
            card.colors.every((c) => deck.colors.includes(c));
        return rank + (castable ? 0 : 6) - (deck.has(card.name) ? 18 : 0);
    };
    return hits
        .map((hit) => ({ card: hit.card, weight: weigh(hit) }))
        .sort(
            (a, b) =>
                a.weight - b.weight || a.card.name.localeCompare(b.card.name)
        )
        .slice(0, shown)
        .map(({ card }) => card);
}
