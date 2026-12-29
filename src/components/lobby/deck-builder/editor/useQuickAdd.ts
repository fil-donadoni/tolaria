import { useDeferredValue, useMemo } from "react";
import {
    FORMAT_RULES,
    ORACLE_LEGAL_NAMES,
    isOracleLegalityFormatId,
} from "@convex/formats";
import type { DeckRow } from "~/lib/deck-page/deckPageTypes";
import { parseQuickAdd, quickAddMatches } from "~/lib/quickAdd";
import { useSearchIndex } from "~/lib/searchIndex";
import {
    makeCatalogueEntry,
    matchesFormatSets,
    type CardIndexEntry,
} from "../useCardSearch";
import type { DeckEditor } from "./useDeckEditor";

/** The cards the quick add offers for what is typed (issue #15196). Only
 *  those the deck's Format takes; on Tabletop every printed card. */
export function useQuickAdd(editor: DeckEditor, typed: string) {
    const { format, colors, copiesNamed, rowOf, fullCatalogue } = editor;
    const { rows: index } = useSearchIndex();
    const started = typed.trim() !== "";
    const catalogue =
        format === "manual" && started ? fullCatalogue?.rows : undefined;
    const pool = useMemo<readonly CardIndexEntry[]>(() => {
        if (!index) return [];
        if (format !== "manual") {
            const names = isOracleLegalityFormatId(format)
                ? ORACLE_LEGAL_NAMES[format]
                : null;
            const { allowedSets } = FORMAT_RULES[format];
            return index.filter((r) =>
                matchesFormatSets(
                    r.prints,
                    r.supertypes,
                    allowedSets,
                    names ? { name: r.name, legalNames: names } : undefined
                )
            );
        }
        // The catalogue holds every printing: one entry a name.
        const known = new Set(index.map((r) => r.nameFold));
        const others = (catalogue ?? []).flatMap((row) => {
            if (known.has(row.nameFold)) return [];
            known.add(row.nameFold);
            const entry = makeCatalogueEntry(row);
            return entry.isToken ? [] : [entry];
        });
        return [...index, ...others];
    }, [index, format, catalogue]);

    const find = (want: string) =>
        quickAddMatches(pool, want, {
            has: (name) => {
                const { main, side } = copiesNamed(name);
                return main + side > 0;
            },
            colors,
        }).map(rowOf);
    const { count, words, want } = parseQuickAdd(typed);
    // The list may trail the typing; Enter never does.
    const shown = useDeferredValue(want);
    // oxlint-disable-next-line react/exhaustive-deps -- `find` closes over these
    const found = useMemo<DeckRow[]>(
        () => find(shown),
        [shown, pool, colors, copiesNamed, rowOf]
    );
    return {
        count,
        words,
        want,
        found,
        ready: index !== undefined,
        /** The answers to exactly what is typed now. */
        settle: () => (shown === want ? found : find(want)),
    };
}
