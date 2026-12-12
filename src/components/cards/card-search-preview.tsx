import { useMemo } from "react";
import {
    CommandGroup,
    CommandItem,
    CommandList,
} from "@/components/ui/command";
import EmptyState from "~/components/ui/empty-state";
import LoadingState from "~/components/ui/loading-state";
import { Skeleton } from "~/components/ui/skeleton";
import {
    DEFAULT_FILTERS,
    MIN_TEXT_QUERY_LENGTH,
    useCardSearch,
    type CardIndexEntry,
} from "~/components/lobby/deck-builder/useCardSearch";

/** How many matches the overlay previews. The builder shows the rest. */
export const CARD_SEARCH_PREVIEW_LIMIT = 8;

/** The value of the "search the deck builder" row: first in the list, so it
 *  is the row cmdk has selected when Enter is pressed. */
export const SUBMIT_ROW_VALUE = "card-search:submit";

function typeLine(entry: CardIndexEntry): string {
    return [...entry.supertypes, ...entry.types, ...entry.subtypes].join(" ");
}

/**
 * The overlay's live preview (issue #12184): the first matches for `query`.
 *
 * It runs `useCardSearch` itself — the deck builder's own hook, with the
 * builder's default filters and only the text set — so the preview cannot
 * disagree with the builder about tokenizing, accent folding, the minimum
 * length or which fields are matched. It mounts inside the open dialog only,
 * which is what defers the card index download until the overlay first opens.
 */
export default function CardSearchPreview({
    query,
    onSearch,
    onPick,
}: {
    query: string;
    onSearch: () => void;
    onPick: (name: string) => void;
}) {
    const filters = useMemo(
        () => ({ ...DEFAULT_FILTERS, text: query }),
        [query]
    );
    const { entries, idle, loading, error } = useCardSearch(filters);
    const shown = entries.slice(0, CARD_SEARCH_PREVIEW_LIMIT);

    // a11y (issue #12459): the input's aria-controls names the
    // list, so it is always rendered; the state messages sit BESIDE an empty
    // list, because a listbox may only hold options and groups.
    const emptyList = <CommandList />;
    if (idle) {
        return (
            <>
                {emptyList}
                <EmptyState
                    className="py-6"
                    message={`Type at least ${MIN_TEXT_QUERY_LENGTH} characters`}
                    description="Matches name, type and rules text"
                />
            </>
        );
    }
    if (error !== null) {
        return (
            <>
                {emptyList}
                <EmptyState className="py-6" message={error} />
            </>
        );
    }
    if (loading) {
        return (
            <>
                {emptyList}
                <LoadingState label="Loading cards" className="p-3">
                    <Skeleton className="h-8 w-full" />
                    <Skeleton className="h-8 w-full" />
                    <Skeleton className="h-8 w-full" />
                </LoadingState>
            </>
        );
    }
    if (shown.length === 0) {
        return (
            <>
                {emptyList}
                <EmptyState className="py-6" message="No cards match" />
            </>
        );
    }
    return (
        <CommandList>
            <CommandGroup>
                <CommandItem value={SUBMIT_ROW_VALUE} onSelect={onSearch}>
                    Show all results in the deck builder
                </CommandItem>
                {shown.map((entry) => (
                    <CommandItem
                        key={entry.cardId}
                        value={entry.cardId}
                        onSelect={() => onPick(entry.name)}
                    >
                        <span className="truncate">{entry.name}</span>
                        <span className="ml-auto truncate text-xs text-text-muted">
                            {typeLine(entry)}
                        </span>
                    </CommandItem>
                ))}
            </CommandGroup>
        </CommandList>
    );
}
