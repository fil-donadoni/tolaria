// The one deck tile (PRD #11621 §I, issue #11639): the home shelf, the match
// setup grid, the join list and the Limited Deck Archive were four tiles for
// near-identical jobs. They are now ONE entity with two declared variants —
// `shelf` (art over name, a fixed-width card in a scroller or grid) and `row`
// (thumbnail beside the text, a full-width list line). Both paint the deck's
// Featured Card art through `FeaturedDeckArt`, so a deck looks the same
// wherever it appears. What a click DOES is supplied by the caller
// (`activation`), as the catalogue states for the card tile.
import type { ReactNode } from "react";
import type { LobbyDeck } from "~/lib/deckTypes";
import DeckTileRow, { type DeckRowContext } from "./deck-tile-row";
import DeckTileShelf from "./deck-tile-shelf";

/** What pressing a shelf tile does: SELECT it (the setup flow) or OPEN it
 *  (the home browses and never selects). */
export type DeckShelfActivation =
    | { kind: "select"; onSelect: (presetId: string) => void }
    | { kind: "open"; onOpen: (presetId: string) => void };

/** What pressing a row does: focus it in the list, or follow a link to it. */
export type DeckRowActivation =
    | { kind: "focus"; onFocus: (presetId: string) => void }
    | { kind: "link" };

export type DeckTileProps = { deck: LobbyDeck; selected?: boolean } & (
    | {
          variant: "shelf";
          activation: DeckShelfActivation;
          /** A line under the name (a search match, the Format). */
          meta?: ReactNode;
          /** The "⋯" overflow, pinned to the tile's corner. */
          menu?: ReactNode;
      }
    | {
          variant: "row";
          activation: DeckRowActivation;
          /** `pick`: a list the player chooses from; `archive`: a record of
           *  decks already built, with legality and reasons in the open. */
          context?: DeckRowContext;
          /** Buttons at the row's trailing edge. */
          actions?: ReactNode;
      }
);

export default function DeckTile(props: DeckTileProps) {
    if (props.variant === "shelf") {
        const { deck, selected = false, activation, meta, menu } = props;
        return (
            <DeckTileShelf
                deck={deck}
                selected={selected}
                activation={activation}
                meta={meta}
                menu={menu}
            />
        );
    }
    const {
        deck,
        selected = false,
        activation,
        context = "pick",
        actions,
    } = props;
    return (
        <DeckTileRow
            deck={deck}
            selected={selected}
            activation={activation}
            context={context}
            actions={actions}
        />
    );
}
