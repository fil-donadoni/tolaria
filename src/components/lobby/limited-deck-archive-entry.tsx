import type { LobbyDeck } from "~/lib/deckTypes";
import DeckTile from "./deck-tile";

/** One deck of the Limited Deck Archive (issue #8409): the deck tile's `row`
 *  variant in its archive context — name, card count and derived legality,
 *  with an illegal deck's reasons in the open rather than in a tooltip a phone
 *  cannot reach. The whole row opens the deck. */
export default function LimitedDeckArchiveEntry({ deck }: { deck: LobbyDeck }) {
    return (
        <li>
            <DeckTile
                variant="row"
                deck={deck}
                context="archive"
                activation={{ kind: "link" }}
            />
        </li>
    );
}
