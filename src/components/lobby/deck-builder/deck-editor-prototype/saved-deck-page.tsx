// PROTOTYPE — where Done lands: the deck page, on the deck in memory.
import { useState } from "react";
import { computeDeckColors } from "~/lib/deckColors";
import type { LobbyDeck } from "~/lib/deckTypes";
import type { DeckPageView } from "~/lib/deckViewPrefs";
import DeckDetail from "../../deck-detail";
import type { ProtoEditor } from "./use-proto-editor";

export default function SavedDeckPage({
    editor,
    onBack,
    onEdit,
}: {
    editor: ProtoEditor;
    onBack: () => void;
    onEdit: () => void;
}) {
    const [view, setView] = useState<DeckPageView>("piles");
    const deck = {
        kind: "user",
        userDeckId: "prototype",
        presetId: "prototype",
        name: editor.name,
        format: editor.format,
        colors: computeDeckColors(editor.deck.main),
        cards: editor.deck.main,
        sideboard: editor.deck.side,
        featuredCardId: editor.art ?? editor.deck.main[0]?.cardId ?? null,
        ...editor.legality,
    } as LobbyDeck;
    return (
        <DeckDetail
            deck={deck}
            isSelected={false}
            onBack={onBack}
            onSelect={() => {}}
            onEdit={onEdit}
            view={view}
            onViewChange={setView}
        />
    );
}
