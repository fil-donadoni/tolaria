// Deck tile specimen (PRD #11621 §I, issue #11639): the one deck tile in both
// declared variants, on the real component. `check:ui` walks it with the rest
// of the census page. The fixtures cover what changes the tile's look: a
// legal deck with art, a selected deck, and an illegal one.
import type { LobbyDeck } from "~/lib/deckTypes";
import DeckTile from "~/components/lobby/deck-tile";
import { Section, Specimen } from "./lib";

// A real preset Scryfall printing id, so the Featured art paints.
const ART_CARD_ID = "d05b92bd-797e-413f-a8b0-32e0937a1ee0";

function fixtureDeck(overrides: Partial<LobbyDeck>): LobbyDeck {
    return {
        kind: "preset",
        presetId: "specimen-deck",
        name: "Mono Red Burn",
        format: "old-school",
        colors: ["R"],
        cards: [],
        featuredCardId: ART_CARD_ID,
        isLegal: true,
        reasons: [],
        ...overrides,
    } as LobbyDeck;
}

const LEGAL = fixtureDeck({ presetId: "specimen-legal" });
const NO_ART = fixtureDeck({
    presetId: "specimen-no-art",
    name: "Empty Deck",
    featuredCardId: null,
});
const ILLEGAL = fixtureDeck({
    presetId: "specimen-illegal",
    name: "Too Few Cards",
    isLegal: false,
    reasons: [{ code: "min-cards", message: "Fewer than 40 cards." }],
});

const NOOP = () => undefined;

export function DeckTileSection() {
    return (
        <Section
            id="deck-tile"
            index="19"
            title="Deck tile"
            blurb="One tile for a deck, two variants: shelf (art over name, fixed width — the home and the match setup) and row (thumbnail beside the text — the join list and the Limited Deck Archive). The caller supplies what a click does."
        >
            <Specimen label="Shelf — select, open, selected, illegal, no art">
                <div className="flex flex-wrap gap-3">
                    <DeckTile
                        variant="shelf"
                        deck={LEGAL}
                        activation={{ kind: "select", onSelect: NOOP }}
                    />
                    <DeckTile
                        variant="shelf"
                        deck={LEGAL}
                        selected
                        activation={{ kind: "select", onSelect: NOOP }}
                    />
                    <DeckTile
                        variant="shelf"
                        deck={ILLEGAL}
                        activation={{ kind: "select", onSelect: NOOP }}
                    />
                    <DeckTile
                        variant="shelf"
                        deck={NO_ART}
                        meta="Old School"
                        activation={{ kind: "open", onOpen: NOOP }}
                    />
                </div>
            </Specimen>
            <Specimen label="Row — pick (focus) and selected">
                <div className="flex flex-col gap-2">
                    <DeckTile
                        variant="row"
                        deck={LEGAL}
                        activation={{ kind: "focus", onFocus: NOOP }}
                    />
                    <DeckTile
                        variant="row"
                        deck={ILLEGAL}
                        selected
                        activation={{ kind: "focus", onFocus: NOOP }}
                    />
                </div>
            </Specimen>
        </Section>
    );
}
