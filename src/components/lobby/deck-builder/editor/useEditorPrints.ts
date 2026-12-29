import { useCallback, useState } from "react";
import type { CardPrinting } from "@convex/cards/catalogue";
import { FORMAT_RULES, type FormatId } from "@convex/formats";
import {
    applyBasicLandArtPreference,
    resolveCanonicalBasicLandCardIds,
    type BasicLandSubtype,
} from "~/components/deckbuilder/basicLands";
import type { WorkingDeck } from "~/components/deckbuilder/deckBuilderVariant";
import { useBasicLandArt } from "~/hooks/useBasicLandArtPreference";
import { followsUserPrints } from "~/lib/deckPrints";
import { ownEntry } from "~/lib/deckEdits";
import { useBasicLandPreferenceRows } from "~/lib/useBasicLandPreferenceRows";
import type { DeckCard } from "~/types/game";
import type { CardIndexEntry } from "../useCardSearch";
import type { DeckEditorProps } from "./editorProps";

const NO_ART: Partial<Record<BasicLandSubtype, string>> = {};

/** Which printing the editor shows and adds (issue #15196): this deck's own,
 *  then the user's, then the default. An admin's taste stays out of a
 *  preset. */
export function useEditorPrints(
    { kind, prints }: Pick<DeckEditorProps, "kind" | "prints">,
    format: FormatId
) {
    const { preferredFor, prefer } = prints;
    const follows = kind === "user" && followsUserPrints(format);
    const preferred = useCallback(
        (name: string): CardPrinting | undefined =>
            follows ? preferredFor(name) : undefined,
        [follows, preferredFor]
    );

    /** The entry one copy of a search result would be. */
    const cardOf = useCallback(
        (
            deck: WorkingDeck,
            entry: CardIndexEntry,
            activeSets: readonly string[]
        ): DeckCard => {
            // `available` is set on catalogue rows only, and their `cardId` is
            // a printing's: the server finds the definition by name.
            const card = {
                cardName: entry.name,
                ...(entry.available === undefined && {
                    definitionId: entry.cardId,
                }),
            };
            // The Set asked for is a choice of printing.
            const asked = entry.prints.find((p) =>
                activeSets.includes(p.setCode)
            );
            if (asked)
                return { ...card, cardId: asked.printId, printChosen: true };
            return (
                ownEntry(deck, (c) => c.cardName === entry.name) ?? {
                    ...card,
                    cardId:
                        preferred(entry.name)?.printId ??
                        entry.prints[0]?.printId ??
                        entry.cardId,
                }
            );
        },
        [preferred]
    );

    const { basicLandArt } = useBasicLandArt(prints);
    const art = kind === "user" ? basicLandArt : NO_ART;
    const { rows, loading } = useBasicLandPreferenceRows(art);
    // An art picked for this deck before it has a copy of that basic.
    const [picked, setPicked] = useState<
        Partial<Record<BasicLandSubtype, DeckCard>>
    >({});
    const basicOf = useCallback(
        (deck: WorkingDeck, subtype: BasicLandSubtype): DeckCard | null => {
            const own =
                ownEntry(deck, (c) => c.cardName === subtype) ??
                picked[subtype];
            if (own) return own;
            const canonical = resolveCanonicalBasicLandCardIds();
            const cardId = applyBasicLandArtPreference(
                canonical,
                art,
                FORMAT_RULES[format].allowedSets,
                rows,
                loading
            )[subtype];
            const definitionId = canonical[subtype];
            return cardId && definitionId
                ? { cardId, cardName: subtype, definitionId }
                : null;
        },
        [art, rows, loading, picked, format]
    );

    return {
        /** The picker offers to keep a printing for the whole game. */
        offersEverywhere: follows,
        preferred,
        prefer,
        cardOf,
        basicOf,
        pickBasic: useCallback(
            (subtype: BasicLandSubtype, card: DeckCard) =>
                setPicked((p) => ({ ...p, [subtype]: card })),
            []
        ),
    };
}
