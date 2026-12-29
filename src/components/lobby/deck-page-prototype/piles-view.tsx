// PROTOTYPE — throwaway. "Piles": Sideboarding's cascades, one per group.
// Phone: a card grid per group, under the sticky curve.
import { Fragment } from "react";
import { cn } from "~/lib/utils";
import ColumnHeader from "./column-header";
import DeckCardTile, { PEEK_PX } from "./deck-card-tile";
import type { DeckBand } from "./deck-groups";
import type { Row, ViewProps } from "./deck-model";
import SplitDivider from "./split-divider";

export default function PilesView({
    focus,
    reader,
    bands,
}: ViewProps & { bands: readonly DeckBand[] }) {
    const tile = (r: Row) => (
        <DeckCardTile
            row={r}
            reader={reader}
            dimmed={!!focus && !focus.ids.has(r.cardId)}
        />
    );
    return (
        <div>
            {bands.map((band, i) => (
                <Fragment key={band.key}>
                    {i > 0 && <SplitDivider bands={bands} />}
                    <div className="grid gap-x-5 gap-y-6 md:grid-cols-[repeat(auto-fill,minmax(10rem,11.25rem))]">
                        {band.groups.map((g) =>
                            g.rows.length === 0 ? (
                                <div
                                    key={g.key}
                                    aria-hidden
                                    className="max-md:hidden"
                                />
                            ) : (
                                <section
                                    key={g.key}
                                    id={`${band.key}-${g.key}`}
                                    aria-label={g.title}
                                    className={cn(
                                        "scroll-mt-32",
                                        g.key === "all" && "md:col-span-full"
                                    )}
                                >
                                    <ColumnHeader group={g} />
                                    <ol
                                        className={cn(
                                            "grid grid-cols-3 gap-x-5 gap-y-3 pr-2 md:pr-0",
                                            g.key === "all"
                                                ? "md:grid-cols-[repeat(auto-fill,minmax(8rem,1fr))]"
                                                : "md:flex md:flex-col md:gap-0"
                                        )}
                                    >
                                        {g.rows.map((r) => (
                                            <li
                                                key={r.cardId}
                                                className={
                                                    g.key === "all"
                                                        ? undefined
                                                        : "md:not-last:h-(--peek)"
                                                }
                                                style={
                                                    {
                                                        "--peek": `${PEEK_PX}px`,
                                                    } as React.CSSProperties
                                                }
                                            >
                                                {tile(r)}
                                            </li>
                                        ))}
                                    </ol>
                                </section>
                            )
                        )}
                    </div>
                </Fragment>
            ))}
        </div>
    );
}
