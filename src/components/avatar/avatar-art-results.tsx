import { useMemo } from "react";
import EmptyState from "~/components/ui/empty-state";
import {
    DEFAULT_FILTERS,
    MIN_TEXT_QUERY_LENGTH,
    useCardSearch,
} from "~/components/lobby/deck-builder/useCardSearch";
import { getArtCropImageUrl, resolveCardImageId } from "~/lib/images";

/** How many art tiles the picker shows. */
export const AVATAR_ART_RESULT_LIMIT = 12;

/** The art search step of the avatar picker (issue #11678): the deck
 *  builder's own matcher (`useCardSearch`), one tile per card whose art is a
 *  real print — a token's synthetic id has no Scryfall art to point at. */
export default function AvatarArtResults({
    query,
    onPick,
}: {
    query: string;
    onPick: (printId: string) => void;
}) {
    const filters = useMemo(
        () => ({ ...DEFAULT_FILTERS, text: query }),
        [query]
    );
    const { entries, idle, loading, error } = useCardSearch(filters);
    if (idle) {
        return (
            <EmptyState
                className="py-4"
                message={`Type at least ${MIN_TEXT_QUERY_LENGTH} characters`}
            />
        );
    }
    if (error !== null) return <EmptyState className="py-4" message={error} />;
    if (loading) return <EmptyState className="py-4" message="Searching…" />;
    const tiles = entries
        .map((entry) => ({
            entry,
            printId: entry.isToken ? null : resolveCardImageId(entry.cardId),
        }))
        .filter(
            (t): t is { entry: typeof t.entry; printId: string } =>
                t.printId !== null
        )
        .slice(0, AVATAR_ART_RESULT_LIMIT);
    if (tiles.length === 0) {
        return <EmptyState className="py-4" message="No cards match" />;
    }
    return (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {tiles.map(({ entry, printId }) => (
                <li key={entry.cardId}>
                    <button
                        type="button"
                        data-avatar-art-tile={printId}
                        onClick={() => onPick(printId)}
                        className="group flex w-full flex-col gap-1 text-left"
                    >
                        <img
                            src={getArtCropImageUrl(printId)}
                            alt=""
                            loading="lazy"
                            draggable={false}
                            className="aspect-[563/451] w-full rounded-panel border border-[var(--hairline)] object-cover group-hover:border-accent"
                        />
                        <span className="truncate text-xs text-text-muted">
                            {entry.name}
                        </span>
                    </button>
                </li>
            ))}
        </ul>
    );
}
