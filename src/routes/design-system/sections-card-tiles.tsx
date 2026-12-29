import { DragDropProvider } from "@dnd-kit/react";
import CardTile, { type CardTileProps } from "@/components/cards/card-tile";
import {
    CARD_TILE_CONTEXTS,
    CARD_TILE_SIZES,
} from "@/components/cards/cardTileVariants";
import DraftAutopickBadge from "@/components/limited/draft-room/draft-autopick-badge";
import DeckCardTile from "@/components/lobby/deck-page/deck-card-tile";
import DeckReaderSpecimen from "./deck-reader-specimen";
import { Section, Specimen, Where } from "./lib";
import OverlaySpecimens, { type OverlaySpecimen } from "./overlay-specimens";
import { PRINT } from "./specimen-fixtures";

/** What each context's specimen tile is wired to: an editing context gets a
 *  drag and a click (its real element, a draggable `role="button"`), the
 *  `preview` context a click only (a native `<button>`). No-ops: a specimen
 *  is measured, never edited. */
const NOOP = () => {};

/** The declared states, one tile each, on the context that uses it. */
const STATES: Array<{ label: string; props: Partial<CardTileProps> }> = [
    { label: "selected", props: { context: "pack", selected: true } },
    { label: "candidate", props: { context: "preview", candidate: true } },
    { label: "pending", props: { context: "pack", pending: true } },
    { label: "unavailable", props: { context: "search", unavailable: true } },
    { label: "count", props: { context: "zone", count: 4 } },
    { label: "featured", props: { context: "zone", featured: true } },
    {
        label: "default pick",
        props: { context: "pack", signal: "default-pick" },
    },
    { label: "unattended", props: { context: "zone", signal: "unattended" } },
    {
        label: "countdown",
        props: {
            context: "pack",
            countdown: <DraftAutopickBadge seconds={5} />,
        },
    },
    { label: "caption", props: { context: "preview", caption: "P1p1" } },
    {
        label: "tag",
        props: {
            context: "preview",
            tag: { label: "banned", tone: "danger" },
        },
    },
    {
        label: "label",
        props: { context: "preview", label: "LEA", selected: true },
    },
];

function wiring(context: CardTileProps["context"], key: string) {
    return context === "preview"
        ? { onClick: NOOP }
        : {
              onClick: NOOP,
              drag: { id: `specimen-${key}`, data: { kind: "specimen" } },
          };
}

/** The two specimens, mounted one at a time behind openers (the grid § 16–18
 *  use). Closed by default, so the census page — and every `dlg-*` / `pick-*`
 *  row `check:ui` walks on it — holds no printed face: those rows are not
 *  flagged `cards`, and a face on them reds the walk. */
const SPECIMENS: readonly OverlaySpecimen[] = [
    {
        slug: "size-context",
        label: "Size × context",
        file: "cards/card-tile.tsx",
        render: () => (
            <div className="flex flex-col gap-4">
                {CARD_TILE_CONTEXTS.map((context) => (
                    <Specimen
                        key={context}
                        label={context}
                        tone="next"
                        className="overflow-x-auto"
                    >
                        <div className="flex flex-wrap items-end gap-4">
                            {CARD_TILE_SIZES.map((size) => (
                                <div
                                    key={size}
                                    className="flex flex-col items-center gap-1"
                                >
                                    <CardTile
                                        cardId={PRINT.bolt}
                                        size={size}
                                        context={context}
                                        title={`${context} · ${size}`}
                                        attrs={{
                                            "data-card-tile-specimen": `${context}-${size}`,
                                        }}
                                        {...wiring(
                                            context,
                                            `${context}-${size}`
                                        )}
                                    />
                                    <Where>{size}</Where>
                                </div>
                            ))}
                        </div>
                    </Specimen>
                ))}
            </div>
        ),
    },
    {
        slug: "states",
        label: "Declared states",
        file: "cards/card-tile.tsx",
        render: () => (
            <Specimen label="states" tone="next">
                <div className="flex flex-wrap items-start gap-4">
                    {STATES.map(({ label, props }) => {
                        const context = props.context ?? "preview";
                        return (
                            <div
                                key={label}
                                className="flex flex-col items-center gap-1"
                            >
                                <CardTile
                                    cardId={PRINT.goblin}
                                    size="small"
                                    title={label}
                                    attrs={{
                                        "data-card-tile-state": label,
                                    }}
                                    {...wiring(context, label)}
                                    {...props}
                                    context={context}
                                />
                                <Where>{label}</Where>
                            </div>
                        );
                    })}
                </div>
            </Specimen>
        ),
    },
    {
        slug: "deck-card",
        label: "Deck card: only a click selects",
        file: "lobby/deck-page/deck-card-tile.tsx",
        render: () => (
            <Specimen
                label="Pointing lifts a card, only a click moves the ring; the last one is not legal"
                tone="next"
            >
                <DeckReaderSpecimen>
                    {(rows, reader) => (
                        <div className="flex flex-wrap items-start gap-6 p-2">
                            {rows.slice(0, 3).map((row, i) => (
                                <div key={row.cardId} className="w-32">
                                    <DeckCardTile
                                        row={row}
                                        reader={reader}
                                        extras={{ illegal: i === 2 }}
                                    />
                                </div>
                            ))}
                        </div>
                    )}
                </DeckReaderSpecimen>
            </Specimen>
        ),
    },
];

/** § 23 — the one card tile (issue #11638, PRD #11621 § E/I): every size ×
 *  context, then every declared state. */
export function CardTilesSection() {
    return (
        <Section
            id="card-tiles"
            index="23"
            title="Card tiles"
            blurb={
                <>
                    One tile for search results, deck zones, the draft pack,
                    review grids, the banlist and the printing picker (
                    <code>components/cards/card-tile.tsx</code>). Size sets the
                    nominal width (an ancestor&apos;s <code>--card-w</code>{" "}
                    wins), the image hint and the ring weight; context sets the
                    touch gesture, the hover cue and how the art loads. Click,
                    double-click and drag are the caller&apos;s.
                </>
            }
        >
            <OverlaySpecimens
                specimens={SPECIMENS}
                openerAttribute="data-card-tile-opener"
                wrap={(mounted) => (
                    <DragDropProvider>{mounted}</DragDropProvider>
                )}
            />
        </Section>
    );
}
