import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { foldCardName } from "@convex/cards/textNormalize";
import type { FormatId } from "@convex/formats";
import { useDebouncedValue } from "~/hooks/useDebouncedValue";
import { correctedQuery } from "~/lib/cardNameMatch";
import type { FullCatalogueResult } from "~/lib/fullCatalogue";
import { useSearchIndex } from "~/lib/searchIndex";
import { takeSearchTokens } from "../searchTokens";
import {
    entrySaysAll,
    textQueryTokens,
    useCardSearch,
    type CardSearchFilters,
} from "../useCardSearch";
import type { useFilterSearchParams } from "../useFilterSearchParams";

/** The text is matched against ~15,000 rules texts: only once typing pauses. */
const SEARCH_DEBOUNCE_MS = 180;

/** The editor's card search: filters live in the URL, finished tokens become
 *  filters, and words no card says are searched as the nearest name. */
export function useEditorSearch({
    url,
    format,
    colors,
    fullCatalogue,
}: {
    url: ReturnType<typeof useFilterSearchParams>;
    format: FormatId;
    /** The colours the deck's cards ask for. */
    colors: readonly string[];
    fullCatalogue?: FullCatalogueResult;
}) {
    const { filters, setFilters } = url;
    const [text, setRawText] = useState(filters.text);
    const setText = (raw: string) => {
        const taken = takeSearchTokens(raw, filters);
        setRawText(taken.text);
        if (taken.filters !== filters) setFilters(taken.filters);
    };
    const debounced = useDebouncedValue(text, SEARCH_DEBOUNCE_MS);
    useEffect(() => {
        if (filters.text !== debounced)
            setFilters((f) => ({ ...f, text: debounced }));
        // Only a pause in the typing writes: another filter's edit must not
        // put an older text back.
        // oxlint-disable-next-line react/exhaustive-deps
    }, [debounced]);

    const { rows: index } = useSearchIndex();
    const catalogue = format === "manual" ? fullCatalogue?.rows : undefined;
    const names = useMemo(
        () => [index ?? [], catalogue ?? []].flat().map((r) => r.nameFold),
        [index, catalogue]
    );
    const words = useDeferredValue(debounced);
    const corrected = useMemo(() => {
        const tokens = textQueryTokens(words);
        if (!index || tokens.length === 0) return null;
        const said =
            index.some((entry) => entrySaysAll(entry, tokens)) ||
            catalogue?.some((row) => {
                const type = row.typeLine.toLowerCase();
                return tokens.every(
                    (t) => row.nameFold.includes(t) || type.includes(t)
                );
            });
        return said ? null : correctedQuery(names, foldCardName(words));
    }, [index, catalogue, names, words]);
    const asked = useMemo(
        () => ({ ...filters, text: corrected ?? debounced }),
        [filters, corrected, debounced]
    );
    const found = useCardSearch(asked, format, fullCatalogue);

    /** What a deck of these colours can cast. */
    const inColors = useMemo<Partial<CardSearchFilters>>(
        () => ({
            colors: [...colors],
            includeColorless: true,
            colorMode: "at-most",
        }),
        [colors]
    );
    return {
        ...found,
        filters,
        setFilters,
        text,
        setText,
        corrected,
        inColors,
    };
}
export type EditorSearch = ReturnType<typeof useEditorSearch>;
