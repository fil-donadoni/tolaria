import type { FormatId } from "@convex/formats";
import type { usePreferredPrints } from "~/hooks/usePreferredPrints";
import type {
    DeckBuilderKind,
    DeckBuilderMode,
    DeckBuilderSinks,
} from "~/lib/deckBuilderDispatch";
import type { LobbyDeck } from "~/lib/deckTypes";
import type { FullCatalogueResult } from "~/lib/fullCatalogue";

export interface DeckEditorProps {
    /** Which kind of deck is edited; it selects the save pair. */
    kind: DeckBuilderKind;
    /** Whether the deck exists already. A new deck reaches the server on Save
     *  only; an existing one saves itself. */
    mode?: DeckBuilderMode;
    /** Format a new deck starts from: the lobby's filter. */
    defaultFormat?: FormatId;
    initialDeck: LobbyDeck | null;
    /** The deck's identity (a user deck id, a preset slug), `null` when new. */
    initialIdentity: string | null;
    initialDeckList: LobbyDeck[];
    sinks: DeckBuilderSinks;
    /** Every printed card, `available` marked. Degrades to the search index
     *  when absent. */
    fullCatalogue?: FullCatalogueResult;
    /** Whose unsaved deck the device keeps. */
    userId: string;
    /** The user's own printings, loaded. */
    prints: ReturnType<typeof usePreferredPrints>;
    /** Leaves the editor: to the deck's page, or to the lobby when there is no
     *  saved deck. */
    onClose: (savedDeckId: string | null) => void;
    onDelete?: () => Promise<void>;
}
