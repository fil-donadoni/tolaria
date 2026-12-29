import {
    definitionOfDeckEntry,
    type DeckEntryIdentity,
} from "~/lib/deckCardShape";
import { buildPreviewBody, type PreviewBodyContent } from "~/lib/preview-body";

/**
 * The preview of a deck entry (issue #15161). A deck stores the chosen
 * PRINTING, which the registry may not know (issue #8387, ADR 0080): the text
 * is then its Card Definition's, the art stays the printing's, and a card the
 * engine does not implement still shows its name and its printed face.
 */
export function buildDeckPreviewBody(
    cardId: string,
    identity: DeckEntryIdentity = {}
): PreviewBodyContent {
    const def = definitionOfDeckEntry(cardId, identity);
    if (!def || def.id === cardId)
        return buildPreviewBody(cardId, undefined, null, identity.cardName);
    return buildPreviewBody(def.id, undefined, null, identity.cardName, cardId);
}
