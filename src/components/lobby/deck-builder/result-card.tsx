import { useMemo } from "react";
import type { CardPrinting } from "@convex/cards/catalogue";
import CardTile from "~/components/cards/card-tile";
import { defaultEdition, preferredEdition } from "~/lib/editions";
import { useScryfallEditions } from "~/lib/scryfallApi";
import type { CardIndexEntry } from "./useCardSearch";
import type { CardDragData } from "./dnd-types";
import PrintingPicker from "./printing-picker";

interface ResultCardProps {
    entry: CardIndexEntry;
    /** Active set filter — drives the default edition when one of the card's
     *  printings belongs to a selected set. */
    activeSets: string[];
    /** The deck's Format allowed Sets (Old School / Alpha 40), `null`
     *  otherwise — pre-filters the `cardPrints` query so those two Formats'
     *  printing pickers never offer a set they'd have to reject (ADR 0140,
     *  issues #4117, #4122). */
    allowedSets: string[] | null;
    /** Whether an Unavailable Card (one the GRE does not implement) is dimmed
     *  and unselectable. TRUE for a real deck — it could not be played. FALSE
     *  in manual mode, where no rule is enforced and every printed card is
     *  playable by construction (ADR 0080), so availability says nothing about
     *  whether the card belongs in the deck. */
    enforceAvailability: boolean;
    /** `definitionId` is omitted for a Full Catalogue entry, whose `cardId`
     *  is a PRINT id rather than a Card Definition id (`makeCatalogueEntry`
     *  in `useCardSearch.ts`) — sending it would store a printing under the
     *  definition field and no later write would ever correct it, because
     *  `withDefinitionId` only fills a MISSING one. Omitted, the server
     *  resolves it (ADR 0140, issue #4117). */
    onAdd: (printId: string, cardName: string, definitionId?: string) => void;
    /** The user's preferred printing of this card (issue #8755), `undefined`
     *  when none is saved. Shown and added instead of the default unless its
     *  Set is outside `allowedSets` or an active Set filter. */
    preferred?: CardPrinting;
    /** Saves a printing picked in the picker as the user's preference. */
    onPrefer: (printing: CardPrinting) => void;
}

export default function ResultCard({
    entry,
    activeSets,
    allowedSets,
    enforceAvailability,
    onAdd,
    preferred,
    onPrefer,
}: ResultCardProps) {
    const isCatalogue = entry.oracleText === "";

    // The printing picker (issue #4122) reads every printing from the Card
    // Prints table (ADR 0140) — promos, Secret Lair and digital-only
    // included — but only once it opens, never eagerly for a results page.
    // Until then the cell shows the hand-written catalogue's default:
    // `defaultEdition` picks the active Set filter's printing when the card
    // has one, else the Definition's own.
    const defaultPrinting = useMemo<CardPrinting>(() => {
        const id = defaultEdition(entry.prints, activeSets);
        return entry.prints.find((p) => p.printId === id) ?? entry.prints[0];
    }, [entry.prints, activeSets]);

    // A Full Catalogue entry's `cardId` is a PRINT id, which
    // `cardPrints.listByCardId` can never match — its printings come from
    // Scryfall's editions search instead, loaded when the picker opens.
    const { editions: scryfallEditions, load: loadEditions } =
        useScryfallEditions(isCatalogue ? entry.name : null);
    const basePrintings = useMemo<readonly CardPrinting[]>(
        () =>
            isCatalogue
                ? (scryfallEditions ?? entry.prints.slice(0, 1))
                : entry.prints,
        [isCatalogue, scryfallEditions, entry.prints]
    );

    // The user's preferred printing lives above the windowed grid (issue
    // #8755), so it survives this cell unmounting on scroll, a new search and
    // a reload; it yields to the default where this view's Sets exclude it.
    const chosen = preferredEdition(
        defaultPrinting,
        preferred,
        allowedSets,
        activeSets
    );
    const selected = chosen.printId;
    const unavailable = enforceAvailability && entry.available === false;

    // The footer is a FIXED-height slot, occupied or not. Every cell is then
    // the same height, which is what lets the grid be windowed by row
    // arithmetic (`gridWindow.ts`) instead of measuring each row — and it
    // also squares up a grid that used to sit ragged, cards at different
    // vertical offsets depending on whether they had an edition selector.
    const renderFooter = (content: React.ReactNode) => (
        <div className="flex h-6 items-center justify-center">{content}</div>
    );

    const picker = (
        <PrintingPicker
            cardName={entry.name}
            cardId={isCatalogue ? null : entry.cardId}
            basePrintings={basePrintings}
            allowedSets={allowedSets}
            selected={chosen}
            onSelect={onPrefer}
            onOpen={loadEditions}
        />
    );

    return (
        <div className="flex w-(--card-w) shrink-0 flex-col gap-1">
            <CardTile
                cardId={selected}
                size="medium"
                context="search"
                fill
                unavailable={unavailable}
                drag={{
                    id: `result:${selected}`,
                    data: {
                        kind: "result",
                        cardId: selected,
                        cardName: entry.name,
                    } satisfies CardDragData,
                }}
                onClick={() =>
                    onAdd(
                        selected,
                        entry.name,
                        isCatalogue ? undefined : entry.cardId
                    )
                }
                title={
                    unavailable
                        ? undefined
                        : `Add ${entry.name} (drag to a zone)`
                }
            />
            {renderFooter(
                unavailable ? (
                    // One line, so it fits the shared footer height. The tile
                    // is already dimmed and click-through — this names the
                    // reason, it does not carry it alone.
                    <span className="type-secondary text-text-disabled leading-none">
                        Unavailable
                    </span>
                ) : (
                    picker
                )
            )}
        </div>
    );
}
