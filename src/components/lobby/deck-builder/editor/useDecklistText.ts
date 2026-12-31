import { reportHandledError } from "~/lib/diagnostics/handled-errors";
import { useDeferredValue, useMemo, useState } from "react";
import { foldCardName } from "@convex/cards/textNormalize";
import { closestNames } from "~/lib/cardNameMatch";
import { deckToText, parseDecklist } from "~/lib/deckImport";
import { makeCatalogueNameResolver } from "~/lib/fullCatalogue";
import { useSearchIndex } from "~/lib/searchIndex";
import { useEarliestPrintFetcher } from "~/lib/useEarliestPrintFetcher";
import type { DeckEditor } from "./useDeckEditor";

const NUMBERED = /^(\d+)x?\s+(.*)$/i;

/** The deck as text (issue #15196): checked while it is written, and put in
 *  the deck's place on demand. */
export function useDecklistText(editor: DeckEditor) {
    const { deck, format, allowedSets, fullCatalogue, empty } = editor;
    const [current] = useState(() => (empty ? "" : deckToText(deck)));
    const [text, setText] = useState(current);
    const [applying, setApplying] = useState(false);
    /** The printings the format allows could not be read. */
    const [printingsFailed, setPrintingsFailed] = useState(false);
    const fetchEarliest = useEarliestPrintFetcher();
    const { rows } = useSearchIndex();
    const catalogue = format === "manual" ? fullCatalogue?.rows : undefined;
    const resolveName = useMemo(
        () => makeCatalogueNameResolver(catalogue),
        [catalogue]
    );
    const checked = useDeferredValue(text);
    const parsed = useMemo(
        () => parseDecklist(checked, format, resolveName),
        [checked, format, resolveName]
    );
    const unknown = useMemo(
        () =>
            [...new Set(parsed.unresolved)].map((line) => {
                const name = foldCardName(NUMBERED.exec(line)?.[2] ?? line);
                const near = [rows ?? [], catalogue ?? []].flatMap((pool) =>
                    closestNames<{ name: string; nameFold: string }>(pool, name)
                );
                const names = new Set(near.map((c) => c.name));
                return { line, near: [...names].slice(0, 3) };
            }),
        [parsed.unresolved, rows, catalogue]
    );

    /** Whether the deck now is the list. */
    const apply = async (): Promise<boolean> => {
        let list = parseDecklist(text, format, resolveName);
        // A format with its own sets decides the printing of a card the deck
        // does not have yet. Failed once, the next press goes without.
        if (allowedSets && !printingsFailed) {
            const has = new Set(
                [...deck.cards, ...deck.sideboard].map((c) => c.cardName)
            );
            const fresh = [...list.cards, ...list.sideboard]
                .filter((c) => !has.has(c.cardName))
                .map((c) => c.cardId);
            if (fresh.length > 0) {
                setApplying(true);
                try {
                    const earliest = await fetchEarliest(fresh, allowedSets);
                    list = parseDecklist(text, format, resolveName, earliest);
                } catch (cause: unknown) {
                    reportHandledError(cause, "decklist-printings");
                    setPrintingsFailed(true);
                    return false;
                } finally {
                    setApplying(false);
                }
            }
        }
        editor.replaceList(list);
        return true;
    };

    return {
        text,
        setText,
        parsed,
        unknown,
        changed: text !== current,
        applying,
        printingsFailed,
        apply,
        /** Puts a card's name in the lines that missed it. */
        correct: (line: string, name: string) =>
            setText((all) =>
                all
                    .split("\n")
                    .map((l) =>
                        l.trim() === line
                            ? `${NUMBERED.exec(line)?.[1] ?? 1} ${name}`
                            : l
                    )
                    .join("\n")
            ),
    };
}
