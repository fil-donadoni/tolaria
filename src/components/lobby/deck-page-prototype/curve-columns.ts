// PROTOTYPE — throwaway. The column template the curve and the piles share.
import type { CSSProperties } from "react";
import type { DeckModel } from "./deck-model";

/** From here Lands and Sideboard stand beside the curve's piles; below it they
 *  take a row of their own, so a card stays wide enough to read its name bar. */
export const INLINE_PX = 1800;

const CARD = "minmax(0,11.25rem)";

/** An empty mana value keeps its place on the axis but not a card's width. */
export function curveColumns(model: DeckModel, inline: boolean): CSSProperties {
    return {
        gridTemplateColumns: [
            ...(inline ? [CARD] : []),
            ...model.buckets.map((b) => (b.count > 0 ? CARD : "1.25rem")),
            ...(inline && model.side.length > 0 ? [CARD] : []),
        ].join(" "),
    };
}
