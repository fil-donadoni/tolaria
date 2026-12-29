import type { CardType } from "@convex/cards/types";

/**
 * The categorical chart slot of each card type (issue #2586): a type keeps its
 * hue in every chart, whatever its rank in the deck. Slots follow CR 300.1's
 * alphabetical order, less `Kindred`: nine types, eight validated slots
 * (`CHART_CATEGORICAL_TOKENS`), so the rarest takes the neutral instead of a
 * ninth, generated hue.
 *
 * LITERAL class strings: Tailwind v4 scans the source text, so a class built
 * at runtime (`` `bg-chart-cat-${i}` ``) never reaches the emitted CSS.
 */
export const CARD_TYPE_CHART_BG: Partial<Record<CardType, string>> = {
    Artifact: "bg-chart-cat-1",
    Battle: "bg-chart-cat-2",
    Creature: "bg-chart-cat-3",
    Enchantment: "bg-chart-cat-4",
    Instant: "bg-chart-cat-5",
    Land: "bg-chart-cat-6",
    Planeswalker: "bg-chart-cat-7",
    Sorcery: "bg-chart-cat-8",
};
