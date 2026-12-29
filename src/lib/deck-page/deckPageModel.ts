import type { Color } from "@convex/cards/types";
import type { CardLookup } from "@convex/deckLayout";
import { MANA_COLORS } from "@convex/gre/manaColors";
import {
    deckCardLookup,
    type DeckCardShapeResolver,
} from "~/lib/deckCardShape";
import { CURVE_LABELS } from "~/lib/deckStats";
import type { DeckCard } from "~/types/game";
import type { DeckRow } from "./deckPageTypes";
import { toDeckRows, totalCopies } from "./deckRows";

/** What the deck asks of one colour, and what it has to answer with. */
export interface DeckManaDemand {
    color: Color;
    /** Mana symbols of the colour across the Maindeck's costs. */
    pips: number;
    /** Copies that could produce it. */
    sources: number;
    asking: readonly DeckRow[];
    making: readonly DeckRow[];
}

/** One bar of the curve. */
export interface DeckCurveBucket {
    index: number;
    label: string;
    rows: readonly DeckRow[];
    count: number;
}

export interface DeckPageModel {
    lookup: CardLookup;
    /** By mana value, then name. */
    main: readonly DeckRow[];
    side: readonly DeckRow[];
    /** The known non-land cards of the Maindeck. */
    spells: readonly DeckRow[];
    buckets: readonly DeckCurveBucket[];
    /** Maindeck copies. */
    size: number;
    spellCount: number;
    creatureCount: number;
    landCount: number;
    totalValue: number;
    /** Over the spells; 0 when there are none. */
    average: number;
    /** Only the colours some cost asks for. */
    mana: readonly DeckManaDemand[];
}

const byManaValue = (a: DeckRow, b: DeckRow) =>
    a.manaValue - b.manaValue || a.name.localeCompare(b.name);

/** Everything the deck page shows, computed once from the deck's two lists
 *  (issue #15161). `resolve` describes the cards the registry does not know. */
export function buildDeckPageModel(
    cards: readonly DeckCard[],
    sideboard: readonly DeckCard[],
    resolve: DeckCardShapeResolver
): DeckPageModel {
    const lookup = deckCardLookup(resolve, [...cards, ...sideboard]);
    const main = toDeckRows(cards, lookup).sort(byManaValue);
    const side = toDeckRows(sideboard, lookup).sort(byManaValue);
    const spells = main.filter((r) => r.known && !r.isLand);
    const spellCount = totalCopies(spells);
    const totalValue = spells.reduce((n, r) => n + r.manaValue * r.count, 0);
    return {
        lookup,
        main,
        side,
        spells,
        buckets: CURVE_LABELS.map((label, index) => {
            const rows = spells.filter((r) => r.bucket === index);
            return { index, label, rows, count: totalCopies(rows) };
        }),
        size: totalCopies(main),
        spellCount,
        creatureCount: totalCopies(spells.filter((r) => r.isCreature)),
        landCount: totalCopies(main.filter((r) => r.isLand)),
        totalValue,
        average: spellCount === 0 ? 0 : totalValue / spellCount,
        mana: MANA_COLORS.map((color) => {
            const asking = main.filter((r) => r.pips[color]);
            const making = main.filter((r) => r.makes.includes(color));
            return {
                color,
                asking,
                making,
                pips: asking.reduce(
                    (n, r) => n + (r.pips[color] ?? 0) * r.count,
                    0
                ),
                sources: totalCopies(making),
            };
        }).filter((m) => m.pips > 0),
    };
}
