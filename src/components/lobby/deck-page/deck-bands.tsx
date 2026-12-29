import { Fragment, type ReactNode } from "react";
import CreatureSplitDivider from "~/components/deckbuilder/creature-split-divider";
import type { DeckBand } from "~/lib/deck-page/deckPageTypes";

/** The deck in one piece, or its two halves around the divider. */
export default function DeckBands({
    bands,
    children,
}: {
    bands: readonly DeckBand[];
    children: (band: DeckBand) => ReactNode;
}) {
    return (
        <div>
            {bands.map((band, i) => (
                <Fragment key={band.key}>
                    {i > 0 && (
                        <CreatureSplitDivider
                            creatures={bands[0].count}
                            others={bands[1].count}
                            className="my-4"
                        />
                    )}
                    {children(band)}
                </Fragment>
            ))}
        </div>
    );
}
